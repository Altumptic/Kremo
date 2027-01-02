// Package passcode turns the passcode on and off, and brings everything Iskro
// has stored in line with it: the chats of every project, the saved settings
// and keys, and the list of projects.
package passcode

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"slices"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/db"
	"github.com/Altumptic/Iskro/internal/memory"
	"github.com/Altumptic/Iskro/internal/projects"
	"github.com/Altumptic/Iskro/internal/vault"
)

// Enabled reports whether a passcode is set.
func Enabled() (bool, error) { return vault.Enabled(config.VaultPath()) }

// Check reports whether passcode is the right one.
func Check(passcode string) error { return vault.Check(config.VaultPath(), passcode) }

// Validate reports whether passcode may be a new one.
func Validate(passcode string) error { return vault.Validate(passcode) }

// Unlock takes the keys into this process.
func Unlock(passcode string) error { return vault.Unlock(config.VaultPath(), passcode) }

// Set sets the first passcode, or replaces the current one.
func Set(ctx context.Context, current, next string) (skipped []string, err error) {
	path := config.VaultPath()
	on, err := vault.Enabled(path)
	if err != nil {
		return nil, err
	}
	if on {
		return nil, vault.Change(path, current, next)
	}
	// The keys from before may be needed to read what is there.
	if err := vault.Require(ctx, path); err != nil {
		return nil, err
	}
	if err := vault.Create(path, next); err != nil {
		return nil, err
	}
	return Apply(ctx)
}

// TurnOff removes the passcode and decrypts what is stored.
func TurnOff(ctx context.Context, current string) (skipped []string, err error) {
	if err := vault.TurnOff(config.VaultPath(), current); err != nil {
		return nil, err
	}
	return Apply(ctx)
}

// Apply encrypts or decrypts everything stored. It returns the data
// directories another Iskro has open: they follow when they are opened next.
func Apply(ctx context.Context) (skipped []string, err error) {
	var errs []error
	list, err := projects.Load()
	if err != nil {
		errs = append(errs, fmt.Errorf("read the projects: %w", err))
		list = &projects.ProjectList{}
	}
	errs = append(errs, config.ApplyVault(ctx, config.GlobalConfigData(), projects.Path(), memory.UserPath()))

	// Those open here first: they are in use, and there are few of them.
	dirs := db.OpenDirs()
	for _, p := range list.Projects {
		if !slices.Contains(dirs, p.DataDir) {
			dirs = append(dirs, p.DataDir)
		}
	}
	for _, dir := range dirs {
		if dir == "" {
			continue
		}
		err := db.ApplyVault(ctx, dir)
		if errors.Is(err, db.ErrInUse) {
			skipped = append(skipped, dir)
			err = nil
		}
		if err == nil {
			err = config.ApplyVault(ctx, filepath.Join(dir, "iskro.json"), filepath.Join(dir, memory.FileName))
		}
		if err != nil {
			slog.Error("Failed to apply the passcode", "dir", dir, "error", err)
			errs = append(errs, fmt.Errorf("%s: %w", dir, err))
		}
	}
	return skipped, errors.Join(errs...)
}
