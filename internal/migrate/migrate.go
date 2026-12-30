// Package migrate carries data saved under the application's former name over
// to the Kremo layout.
//
// The layout Kremo writes is:
//
//	config  ~/.config/kremo/             kremo.json, kremorc, skills, plugins
//	data    ~/.local/share/kremo/        kremo.json (%LOCALAPPDATA%\kremo)
//	project <project>/.kremo/            kremo.db, logs, per-project state
//
// A migration copies and never moves or overwrites, so the old installation
// keeps working and a failed run loses nothing.
package migrate

import (
	"cmp"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// The former name is spelled in two halves so that a brand-wide rename
// cannot rewrite it.
const (
	legacyName  = "cru" + "sh"
	currentName = "kremo"
)

// Pair is a legacy directory and the Kremo directory that replaces it.
type Pair struct {
	From, To string
}

// Pairs lists the directories to migrate for a project in workingDir.
func Pairs(workingDir string) []Pair {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	configHome := cmp.Or(os.Getenv("XDG_CONFIG_HOME"), filepath.Join(home, ".config"))
	dataHome := os.Getenv("XDG_DATA_HOME")
	if dataHome == "" {
		if runtime.GOOS == "windows" {
			dataHome = cmp.Or(os.Getenv("LOCALAPPDATA"), filepath.Join(home, "AppData", "Local"))
		} else {
			dataHome = filepath.Join(home, ".local", "share")
		}
	}
	pair := func(parent, prefix string) Pair {
		return Pair{
			From: filepath.Join(parent, prefix+legacyName),
			To:   filepath.Join(parent, prefix+currentName),
		}
	}
	// An explicit directory override means the caller manages the layout.
	var pairs []Pair
	if os.Getenv("KREMO_GLOBAL_CONFIG") == "" {
		pairs = append(pairs, pair(configHome, ""))
	}
	if os.Getenv("KREMO_GLOBAL_DATA") == "" {
		pairs = append(pairs, pair(dataHome, ""))
	}
	if workingDir != "" {
		pairs = append(pairs, pair(workingDir, "."))
	}
	return pairs
}

// Run copies every legacy directory whose Kremo counterpart does not exist
// yet and returns the pairs it copied.
func Run(pairs []Pair) ([]Pair, error) {
	var (
		done []Pair
		errs []error
	)
	for _, p := range pairs {
		info, err := os.Stat(p.From)
		if err != nil || !info.IsDir() {
			continue
		}
		if _, err := os.Lstat(p.To); !errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err := copyDir(p.From, p.To); err != nil {
			errs = append(errs, fmt.Errorf("migrate %s: %w", p.From, err))
			continue
		}
		done = append(done, p)
	}
	return done, errors.Join(errs...)
}

// copyDir copies from into a staging directory and renames it into place, so
// that an interrupted copy is retried instead of being taken as complete.
func copyDir(from, to string) error {
	staging, err := os.MkdirTemp(filepath.Dir(to), filepath.Base(to)+".migrating-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(staging)

	err = filepath.WalkDir(from, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(from, path)
		if err != nil {
			return err
		}
		if rel == "." {
			return nil
		}
		target := filepath.Join(staging, renamed(rel))
		switch {
		case d.IsDir():
			return os.MkdirAll(target, 0o700)
		case d.Type().IsRegular():
			// Locks belong to processes of the old installation.
			if strings.HasSuffix(d.Name(), ".lock") {
				return nil
			}
			return copyFile(path, target)
		default:
			// Links and sockets are not data.
			return nil
		}
	})
	if err != nil {
		return err
	}
	return os.Rename(staging, to)
}

// renamed maps a file named after the former application, such as its config
// or database, to the Kremo name. Directories keep their names.
func renamed(rel string) string {
	dir, base := filepath.Split(rel)
	for _, prefix := range []string{"", "."} {
		if rest, ok := strings.CutPrefix(base, prefix+legacyName); ok &&
			(rest == "rc" || strings.HasPrefix(rest, ".")) {
			return dir + prefix + currentName + rest
		}
	}
	return rel
}

func copyFile(from, to string) (err error) {
	info, err := os.Stat(from)
	if err != nil {
		return err
	}
	src, err := os.Open(from)
	if err != nil {
		return err
	}
	defer src.Close()
	dst, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, info.Mode().Perm())
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, dst.Close()) }()
	_, err = io.Copy(dst, src)
	return err
}
