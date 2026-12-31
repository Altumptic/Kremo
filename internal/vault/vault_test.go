package vault

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func newPath(t *testing.T) string {
	t.Helper()
	Reset()
	t.Cleanup(Reset)
	return filepath.Join(t.TempDir(), "data", FileName)
}

func TestNoVaultChangesNothing(t *testing.T) {
	path := newPath(t)
	require.NoError(t, Require(t.Context(), path))
	require.False(t, On())
	sealed, err := Seal([]byte("plain"))
	require.NoError(t, err)
	require.Equal(t, "plain", string(sealed))
	require.ErrorIs(t, Check(path, "1234"), ErrNone)
}

func TestPasscodeProtectsFiles(t *testing.T) {
	path := newPath(t)
	require.ErrorIs(t, Create(path, "123"), ErrPasscodeLength)
	require.NoError(t, Create(path, "код доступу"))
	require.ErrorIs(t, Create(path, "інший"), ErrExists)

	sealed, err := Seal([]byte("secret"))
	require.NoError(t, err)
	require.True(t, Sealed(sealed))
	require.NotContains(t, string(sealed), "secret")

	// A new process.
	Reset()
	_, err = Open(sealed)
	require.ErrorIs(t, err, ErrLocked)
	require.ErrorIs(t, Require(t.Context(), path), ErrLocked)
	require.ErrorIs(t, Unlock(path, "не той"), ErrWrongPasscode)
	require.NoError(t, Unlock(path, "код доступу"))
	plain, err := Open(sealed)
	require.NoError(t, err)
	require.Equal(t, "secret", string(plain))

	sealed[len(sealed)-1] ^= 1
	_, err = Open(sealed)
	require.Error(t, err)
}

func TestChangeKeepsTheData(t *testing.T) {
	path := newPath(t)
	require.NoError(t, Create(path, "first"))
	sealed, err := Seal([]byte("secret"))
	require.NoError(t, err)
	require.ErrorIs(t, Change(path, "wrong", "second"), ErrWrongPasscode)
	require.NoError(t, Change(path, "first", "second"))

	Reset()
	require.ErrorIs(t, Unlock(path, "first"), ErrWrongPasscode)
	require.NoError(t, Unlock(path, "second"))
	plain, err := Open(sealed)
	require.NoError(t, err)
	require.Equal(t, "secret", string(plain))
}

// A project left encrypted while the passcode was off must open after a new
// passcode too, though nothing new is encrypted with the old key.
func TestOldKeysOutliveTheirPasscode(t *testing.T) {
	path := newPath(t)
	require.NoError(t, Create(path, "first"))
	sealed, err := Seal([]byte("secret"))
	require.NoError(t, err)
	old := DatabaseKeys()
	require.NoError(t, TurnOff(path, "first"))
	require.False(t, On())

	Reset()
	require.NoError(t, Require(t.Context(), path), "nothing to ask for")
	_, err = Open(sealed)
	require.NoError(t, err)

	require.NoError(t, Create(path, "second"))
	require.Len(t, DatabaseKeys(), 2)
	require.NotEqual(t, old[0], DatabaseKeys()[0])
	require.Equal(t, old[0], DatabaseKeys()[1])
	_, err = Open(sealed)
	require.NoError(t, err)

	data, err := os.ReadFile(path)
	require.NoError(t, err)
	require.NotContains(t, string(data), "retired")
}

func TestWrongPasscodesSlowDown(t *testing.T) {
	path := newPath(t)
	require.NoError(t, Create(path, "right"))
	for range 3 {
		require.ErrorIs(t, Check(path, "wrong"), ErrWrongPasscode)
	}
	var wait *WaitError
	require.ErrorAs(t, Check(path, "right"), &wait)
	require.Positive(t, wait.For)
}

func TestRequireAsksUntilRight(t *testing.T) {
	path := newPath(t)
	require.NoError(t, Create(path, "right"))
	Reset()
	answers := []string{"wrong", "right"}
	var again []bool
	Ask = func(_ context.Context, a bool) (string, error) {
		again = append(again, a)
		next := answers[0]
		answers = answers[1:]
		return next, nil
	}
	t.Cleanup(func() { Ask = nil })
	require.NoError(t, Require(t.Context(), path))
	require.Equal(t, []bool{false, true}, again)
	require.True(t, On())

	Reset()
	cancelled := errors.New("cancelled")
	Ask = func(context.Context, bool) (string, error) { return "", cancelled }
	require.ErrorIs(t, Require(t.Context(), path), cancelled)
}

func TestCopySurvivesADamagedVault(t *testing.T) {
	path := newPath(t)
	require.NoError(t, Create(path, "right"))
	require.NoError(t, os.WriteFile(path, []byte("{"), 0o600))
	Reset()
	require.NoError(t, Unlock(path, "right"))
}

func TestKeyMovesToAnotherProcess(t *testing.T) {
	path := newPath(t)
	require.NoError(t, Create(path, "right"))
	key, on := Key()
	require.True(t, on)
	sealed, err := Seal([]byte("secret"))
	require.NoError(t, err)
	Reset()
	require.ErrorIs(t, UseKey(path, strings.Repeat("0", len(key))), ErrWrongPasscode)
	require.ErrorIs(t, UseKey(path, "xyz"), ErrWrongPasscode)
	require.NoError(t, UseKey(path, key))
	plain, err := Open(sealed)
	require.NoError(t, err)
	require.Equal(t, "secret", string(plain))
}
