// Package migrate brings data saved under the former names of the application
// over to the Iskro layout.
//
// The layout Iskro writes is:
//
//	config  ~/.config/iskro/             iskro.json, iskrorc, skills, plugins
//	data    ~/.local/share/iskro/        iskro.json (%LOCALAPPDATA%\iskro)
//	project <project>/.iskro/            iskro.db, logs, per-project state
//
// Kremo is what Iskro was called up to version 0.1, so its data moves: a copy
// would leave a second, possibly unencrypted, set of chats behind. Crush is
// another program that may still be in use, so its data is copied. Nothing is
// ever overwritten, and a run that was cut short is picked up by the next one.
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

	"github.com/Altumptic/Iskro/internal/lock"
)

const (
	currentName = "iskro"
	// formerName is the name of this application up to version 0.1.
	formerName = "kremo"
	// forkedName is the application Iskro grew out of.
	forkedName = "crush"
)

// ErrInUse means that the application under its former name still works with
// the data.
var ErrInUse = errors.New("an older Iskro, still called Kremo, is open: close it and start again")

// Pair is a directory under a former name and the one that replaces it.
type Pair struct {
	From, To string
	// name is the former name.
	name string
}

// pairsIn lists the former directories in parent, the most recent name first.
func pairsIn(parent, prefix string) []Pair {
	to := filepath.Join(parent, prefix+currentName)
	return []Pair{
		{From: filepath.Join(parent, prefix+formerName), To: to, name: formerName},
		{From: filepath.Join(parent, prefix+forkedName), To: to, name: forkedName},
	}
}

// Env lets variables set for the former name count, unless the current one is
// set as well.
func Env() {
	for _, entry := range os.Environ() {
		name, value, _ := strings.Cut(entry, "=")
		rest, ok := strings.CutPrefix(name, "KREMO_")
		if !ok {
			continue
		}
		if _, set := os.LookupEnv("ISKRO_" + rest); !set {
			_ = os.Setenv("ISKRO_"+rest, value)
		}
	}
}

// Global brings the user's settings and data over.
func Global() ([]Pair, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, nil
	}
	dataHome := os.Getenv("XDG_DATA_HOME")
	if dataHome == "" {
		if runtime.GOOS == "windows" {
			dataHome = cmp.Or(os.Getenv("LOCALAPPDATA"), filepath.Join(home, "AppData", "Local"))
		} else {
			dataHome = filepath.Join(home, ".local", "share")
		}
	}
	var (
		pairs []Pair
		errs  []error
	)
	// An explicit directory keeps its place, and only the files in it get
	// their new names.
	for _, place := range []struct{ override, parent string }{
		{"ISKRO_GLOBAL_CONFIG", cmp.Or(os.Getenv("XDG_CONFIG_HOME"), filepath.Join(home, ".config"))},
		{"ISKRO_GLOBAL_DATA", dataHome},
	} {
		if dir := os.Getenv(place.override); dir != "" {
			errs = append(errs, Files(dir))
			continue
		}
		pairs = append(pairs, pairsIn(place.parent, "")...)
	}
	done, err := run(pairs)
	return done, errors.Join(append(errs, err)...)
}

// ProjectDirs are the former names of a project's data directory, the most
// recent one first.
var ProjectDirs = []string{"." + formerName, "." + forkedName}

// Project brings the data directory in the folder dir over.
func Project(dir string) error {
	_, err := run(pairsIn(dir, "."))
	return err
}

// DataDir returns where the data directory dir of a project is now, and moves
// it there when that has not happened yet. A directory that cannot be moved
// keeps its name.
func DataDir(dir string) string {
	if filepath.Base(dir) != "."+formerName {
		return dir
	}
	parent := filepath.Dir(dir)
	to := filepath.Join(parent, "."+currentName)
	if _, err := run(pairsIn(parent, ".")[:1]); err != nil || !exists(to) {
		return dir
	}
	return to
}

// run brings over every directory whose replacement does not exist yet, and
// returns those it did. One that fails keeps the older names of the same
// directory from taking its place.
func run(pairs []Pair) ([]Pair, error) {
	var (
		done   []Pair
		errs   []error
		failed = map[string]bool{}
	)
	for _, p := range pairs {
		info, err := os.Stat(p.From)
		if err != nil || !info.IsDir() || exists(p.To) || failed[p.To] {
			continue
		}
		if p.name == formerName {
			err = move(p.From, p.To)
		} else {
			err = copyDir(p)
		}
		if err != nil {
			failed[p.To] = true
			errs = append(errs, fmt.Errorf("%s: %w", p.From, err))
			continue
		}
		done = append(done, p)
	}
	return done, errors.Join(errs...)
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return !errors.Is(err, fs.ErrNotExist)
}

// move gives the files in from their new names and then the directory itself,
// so that from is there to be found until all of it is done.
func move(from, to string) error {
	if err := Files(from); err != nil {
		return err
	}
	err := os.Rename(from, to)
	if err != nil && exists(to) && !exists(from) {
		// Another process was faster.
		return nil
	}
	return inUse(err)
}

// inUse explains why a rename failed: on Windows an open file is what keeps
// itself and its directory in place.
func inUse(err error) error {
	if err != nil && runtime.GOOS == "windows" {
		return fmt.Errorf("%w (%w)", ErrInUse, err)
	}
	return err
}

// Files gives the files of a data or settings directory their new names.
func Files(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		return err
	}
	var names []string
	for _, entry := range entries {
		name := entry.Name()
		if entry.Type().IsRegular() && renamed(name, formerName) != name && !strings.HasSuffix(name, ".lock") {
			names = append(names, name)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "logs", formerName+".log")); err == nil {
		names = append(names, filepath.Join("logs", formerName+".log"))
	}
	if len(names) == 0 {
		return nil
	}

	// A database must not lose its journal to a program that writes to it.
	held := filepath.Join(dir, formerName+".lock")
	if exists(held) {
		release, err := lock.TryFile(held)
		if errors.Is(err, lock.ErrContended) {
			return ErrInUse
		}
		if err == nil {
			release()
		}
	}
	// The journals of a database go first: without the database next to them,
	// the next run finishes what this one began.
	for _, last := range []bool{false, true} {
		for _, name := range names {
			if strings.HasSuffix(name, ".db") != last {
				continue
			}
			target := filepath.Join(dir, renamed(name, formerName))
			if exists(target) {
				continue
			}
			if err := os.Rename(filepath.Join(dir, name), target); err != nil && !errors.Is(err, fs.ErrNotExist) {
				return inUse(err)
			}
		}
	}
	return nil
}

// copyDir copies a directory into a staging one and renames that into place,
// so that an interrupted copy is retried instead of being taken as complete.
func copyDir(p Pair) error {
	from, to := p.From, p.To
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
		target := filepath.Join(staging, renamed(rel, p.name))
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

// renamed maps a file named after the application under a former name, such as
// its config or database, to the current one. Directories keep their names.
func renamed(rel, former string) string {
	dir, base := filepath.Split(rel)
	for _, prefix := range []string{"", "."} {
		if rest, ok := strings.CutPrefix(base, prefix+former); ok &&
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
