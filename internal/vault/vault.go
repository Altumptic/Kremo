// Package vault keeps Iskro's data encrypted while a passcode is set.
//
// A random key encrypts the data, and the passcode only wraps that key, so
// changing the passcode rewrites one small file. The key lives in the memory
// of a running Iskro: locking the screen hides everything from whoever sits
// at the keyboard, while the agent keeps working with the key.
//
// Without a passcode there is no vault file and nothing here does anything.
package vault

import (
	"bytes"
	"context"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Altumptic/Iskro/internal/fsext"
	"golang.org/x/crypto/argon2"
	"golang.org/x/crypto/chacha20poly1305"
)

const (
	// FileName is the vault's name, next to the global data file.
	FileName = "vault.json"

	// MinPasscode is the fewest characters a passcode may have.
	MinPasscode = 4

	maxPasscode = 256
	keySize     = 32
	version     = 1

	// The Argon2id cost of one guess: about a tenth of a second and 64 MiB.
	argonTime    = 3
	argonMemory  = 64 << 10
	argonThreads = 4
)

var (
	// ErrWrongPasscode is returned for a passcode that does not fit.
	ErrWrongPasscode = errors.New("wrong passcode")

	// ErrLocked is returned when data is encrypted and nobody can be asked
	// for the passcode.
	ErrLocked = errors.New("Iskro is protected with a passcode: run it in a terminal, or set ISKRO_PASSCODE") //nolint:staticcheck

	// ErrPasscodeLength is returned for a new passcode of a wrong length.
	ErrPasscodeLength = fmt.Errorf("a passcode needs %d to %d characters", MinPasscode, maxPasscode)

	// ErrExists is returned by Create when a passcode is already set.
	ErrExists = errors.New("a passcode is already set")

	// ErrNone is returned when an operation needs a passcode and none is set.
	ErrNone = errors.New("no passcode is set")
)

// WaitError is returned instead of checking a passcode after too many wrong
// ones in a row.
type WaitError struct{ For time.Duration }

func (e *WaitError) Error() string {
	return fmt.Sprintf("too many wrong passcodes, wait %d s", int(e.For.Round(time.Second)/time.Second))
}

// file is what is stored on disk.
type file struct {
	Version int    `json:"version"`
	Salt    []byte `json:"salt,omitempty"`
	Time    uint32 `json:"time,omitempty"`
	Memory  uint32 `json:"memory,omitempty"`
	Threads uint8  `json:"threads,omitempty"`
	// Wrapped holds the keys, encrypted with the passcode.
	Wrapped []byte `json:"wrapped,omitempty"`
	// Check tells whether a key from another process is the right one.
	Check []byte `json:"check,omitempty"`
	// Retired holds the keys in the clear once the passcode is turned off:
	// a project that was not opened since is still encrypted with them.
	Retired []byte `json:"retired,omitempty"`
}

func (f *file) on() bool { return len(f.Wrapped) > 0 }

// state is what this process knows. The first key is the one in use; the
// others are from passcodes that were turned off before.
var (
	mu    sync.Mutex
	keys  [][]byte
	isOn  bool
	wrong int
	until time.Time
)

// Ask asks the person for the passcode. again says that the previous answer
// was wrong. It is nil where nobody can be asked.
var Ask func(ctx context.Context, again bool) (string, error)

func read(path string) (*file, error) {
	var firstErr error
	for _, p := range []string{path, path + ".bak"} {
		data, err := fsext.ReadFile(p)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err == nil {
			var f file
			if err = json.Unmarshal(data, &f); err == nil {
				if f.Version != version || f.on() == (len(f.Retired) > 0) {
					err = errors.New("unknown format")
				} else {
					return &f, nil
				}
			}
		}
		if firstErr == nil {
			firstErr = fmt.Errorf("read the passcode file %s: %w", p, err)
		}
	}
	return nil, firstErr
}

// write stores f twice: without this file the encrypted data is lost.
func write(path string, f *file) error {
	data, err := json.MarshalIndent(f, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	if err := fsext.AtomicWriteFile(path, data, 0o600); err != nil {
		return fmt.Errorf("write the passcode file: %w", err)
	}
	// An outdated copy would hold the old passcode, so it must not stay.
	if err := fsext.AtomicWriteFile(path+".bak", data, 0o600); err != nil {
		slog.Warn("Failed to write the copy of the passcode file", "error", err)
		_ = os.Remove(path + ".bak")
	}
	return nil
}

// Enabled reports whether a passcode protects the vault at path.
func Enabled(path string) (bool, error) {
	f, err := read(path)
	return f != nil && f.on(), err
}

func wrapper(passcode string, f *file) ([]byte, error) {
	// The file could be tampered with: a huge cost would hang Iskro.
	if f.Time == 0 || f.Time > 64 || f.Memory > 1<<20 || f.Threads == 0 || len(f.Salt) < 16 {
		return nil, errors.New("the passcode file is damaged")
	}
	return argon2.IDKey([]byte(passcode), f.Salt, f.Time, f.Memory, f.Threads, chacha20poly1305.KeySize), nil
}

// Validate reports whether passcode may be a new one.
func Validate(passcode string) error {
	if n := utf8.RuneCountInString(passcode); n < MinPasscode || n > maxPasscode {
		return ErrPasscodeLength
	}
	return nil
}

func wrap(passcode string, all [][]byte) (*file, error) {
	if err := Validate(passcode); err != nil {
		return nil, err
	}
	f := &file{Version: version, Salt: make([]byte, 16), Time: argonTime, Memory: argonMemory, Threads: argonThreads}
	_, _ = rand.Read(f.Salt)
	k, err := wrapper(passcode, f)
	if err != nil {
		return nil, err
	}
	f.Check = derive(all[0], "kremo check")
	f.Wrapped, err = seal(k, bytes.Join(all, nil))
	return f, err
}

func unwrap(passcode string, f *file) ([][]byte, error) {
	k, err := wrapper(passcode, f)
	if err != nil {
		return nil, err
	}
	plain, err := open(k, f.Wrapped)
	if err != nil {
		return nil, ErrWrongPasscode
	}
	return split(plain)
}

func split(all []byte) ([][]byte, error) {
	if len(all) == 0 || len(all)%keySize != 0 {
		return nil, errors.New("the passcode file is damaged")
	}
	var out [][]byte
	for len(all) > 0 {
		out = append(out, all[:keySize:keySize])
		all = all[keySize:]
	}
	return out, nil
}

// verify unwraps the keys at path, slowing down after wrong passcodes. The
// caller holds mu.
func verify(path, passcode string) ([][]byte, error) {
	f, err := read(path)
	if err != nil {
		return nil, err
	}
	if f == nil || !f.on() {
		return nil, ErrNone
	}
	if left := time.Until(until); left > 0 {
		return nil, &WaitError{For: left}
	}
	got, err := unwrap(passcode, f)
	if errors.Is(err, ErrWrongPasscode) {
		wrong++
		if wrong >= 3 {
			until = time.Now().Add(min(time.Second<<min(wrong-2, 5), 30*time.Second))
		}
	}
	if err == nil {
		wrong, until = 0, time.Time{}
	}
	return got, err
}

// Check reports whether passcode is the one that protects the vault at path.
func Check(path, passcode string) error {
	mu.Lock()
	defer mu.Unlock()
	_, err := verify(path, passcode)
	return err
}

// Unlock takes the keys of the vault at path into this process.
func Unlock(path, passcode string) error {
	mu.Lock()
	defer mu.Unlock()
	got, err := verify(path, passcode)
	if err == nil {
		keys, isOn = got, true
	}
	return err
}

// Require makes sure this process has the keys of the vault at path, asking
// for the passcode when it must. Without a vault it does nothing.
func Require(ctx context.Context, path string) error {
	mu.Lock()
	have := len(keys) > 0
	mu.Unlock()
	if have {
		return nil
	}
	f, err := read(path)
	if err != nil || f == nil {
		return err
	}
	if !f.on() {
		old, err := split(f.Retired)
		if err != nil {
			return err
		}
		mu.Lock()
		keys, isOn = old, false
		mu.Unlock()
		return nil
	}
	if Ask == nil {
		return ErrLocked
	}
	for again := false; ; again = true {
		passcode, err := Ask(ctx, again)
		if err != nil {
			return err
		}
		err = Unlock(path, passcode)
		var wait *WaitError
		switch {
		case err == nil:
			return nil
		case errors.As(err, &wait):
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(wait.For):
			}
		case !errors.Is(err, ErrWrongPasscode):
			return err
		}
	}
}

// Create protects the vault at path with a first passcode and starts using a
// new key in this process.
func Create(path, passcode string) error {
	mu.Lock()
	defer mu.Unlock()
	f, err := read(path)
	if err != nil {
		return err
	}
	key := make([]byte, keySize)
	_, _ = rand.Read(key)
	all := [][]byte{key}
	if f != nil {
		if f.on() {
			return ErrExists
		}
		// The old key was readable on disk, so it is not used again.
		old, err := split(f.Retired)
		if err != nil {
			return err
		}
		all = append(all, old...)
	}
	if f, err = wrap(passcode, all); err != nil {
		return err
	}
	if err := write(path, f); err != nil {
		return err
	}
	keys, isOn = all, true
	return nil
}

// Change replaces the passcode. The data stays as it is.
func Change(path, current, next string) error {
	mu.Lock()
	defer mu.Unlock()
	all, err := verify(path, current)
	if err != nil {
		return err
	}
	f, err := wrap(next, all)
	if err != nil {
		return err
	}
	return write(path, f)
}

// TurnOff removes the passcode. The keys stay on disk in the clear, because
// a project is decrypted only when it is opened next.
func TurnOff(path, current string) error {
	mu.Lock()
	defer mu.Unlock()
	all, err := verify(path, current)
	if err != nil {
		return err
	}
	if err := write(path, &file{Version: version, Retired: bytes.Join(all, nil)}); err != nil {
		return err
	}
	keys, isOn = all, false
	return nil
}

// Key returns this process's data key in hexadecimal, for the server a client
// starts, and false when there is none.
func Key() (string, bool) {
	mu.Lock()
	defer mu.Unlock()
	return hex.EncodeToString(bytes.Join(keys, nil)), isOn
}

// UseKey takes over a key from Key for the vault at path.
func UseKey(path, key string) error {
	f, err := read(path)
	if err != nil {
		return err
	}
	if f == nil || !f.on() {
		return ErrNone
	}
	raw, err := hex.DecodeString(key)
	if err != nil {
		return ErrWrongPasscode
	}
	all, err := split(raw)
	if err != nil || subtle.ConstantTimeCompare(derive(all[0], "kremo check"), f.Check) != 1 {
		return ErrWrongPasscode
	}
	mu.Lock()
	defer mu.Unlock()
	keys, isOn = all, true
	return nil
}

// On reports whether this process must keep its data encrypted.
func On() bool {
	mu.Lock()
	defer mu.Unlock()
	return isOn
}

// DatabaseKeys returns the keys a database may be encrypted with, in
// hexadecimal. While On, the first is the one it should be encrypted with.
func DatabaseKeys() []string {
	mu.Lock()
	defer mu.Unlock()
	out := make([]string, 0, len(keys))
	for _, k := range keys {
		out = append(out, hex.EncodeToString(derive(k, "kremo database")))
	}
	return out
}

// derive keeps the uses of a key apart.
func derive(key []byte, use string) []byte {
	out, err := hkdf.Key(sha256.New, key, nil, use, keySize)
	if err != nil {
		panic(err) // Only for an impossible length.
	}
	return out
}

// sealedPrefix starts every file Seal encrypted.
var sealedPrefix = []byte("KREMO-ENCRYPTED-1\n")

// Sealed reports whether data comes from Seal.
func Sealed(data []byte) bool { return bytes.HasPrefix(data, sealedPrefix) }

// Seal encrypts a file while a passcode is set, and returns it as it is
// otherwise.
func Seal(data []byte) ([]byte, error) {
	mu.Lock()
	defer mu.Unlock()
	if !isOn {
		return data, nil
	}
	box, err := seal(derive(keys[0], "kremo files"), data)
	if err != nil {
		return nil, err
	}
	return append(bytes.Clone(sealedPrefix), box...), nil
}

// Open returns the content of a file, decrypting it if Seal encrypted it.
func Open(data []byte) ([]byte, error) {
	if !Sealed(data) {
		return data, nil
	}
	mu.Lock()
	defer mu.Unlock()
	if len(keys) == 0 {
		return nil, ErrLocked
	}
	for _, k := range keys {
		if plain, err := open(derive(k, "kremo files"), data[len(sealedPrefix):]); err == nil {
			return plain, nil
		}
	}
	return nil, errors.New("this file is encrypted with another passcode, or damaged")
}

func seal(key, plain []byte) ([]byte, error) {
	aead, err := chacha20poly1305.NewX(key)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, aead.NonceSize(), aead.NonceSize()+len(plain)+aead.Overhead())
	_, _ = rand.Read(nonce)
	return aead.Seal(nonce, nonce, plain, nil), nil
}

func open(key, box []byte) ([]byte, error) {
	aead, err := chacha20poly1305.NewX(key)
	if err != nil {
		return nil, err
	}
	if len(box) < aead.NonceSize() {
		return nil, errors.New("too short")
	}
	return aead.Open(nil, box[:aead.NonceSize()], box[aead.NonceSize():], nil)
}

// Reset forgets the keys. It is for tests.
func Reset() {
	mu.Lock()
	defer mu.Unlock()
	keys, isOn, wrong, until = nil, false, 0, time.Time{}
}
