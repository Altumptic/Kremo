package config

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/Altumptic/Iskro/internal/fsext"
	"github.com/Altumptic/Iskro/internal/lock"
	"github.com/Altumptic/Iskro/internal/vault"
)

// VaultPath returns where the passcode is kept. A --clean start shares the
// one of the data its logins came from.
func VaultPath() string {
	data := GlobalConfigData()
	if clean := cleanLoginsPath(); clean != "" {
		data = clean
	}
	return filepath.Join(filepath.Dir(data), vault.FileName)
}

// RequireVault makes sure this process can read data a passcode protects.
func RequireVault(ctx context.Context) error {
	return vault.Require(ctx, VaultPath())
}

// ReadStateFile reads a file Iskro keeps for itself, decrypting it if a
// passcode protects it.
func ReadStateFile(path string) ([]byte, error) {
	data, err := fsext.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if data, err = vault.Open(data); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return data, nil
}

// WriteStateFile replaces a file Iskro keeps for itself, encrypting it while
// a passcode is set.
func WriteStateFile(path string, data []byte, perm os.FileMode) error {
	data, err := vault.Seal(data)
	if err != nil {
		return err
	}
	return atomicWriteFile(path, data, perm)
}

// rewriteConfigFile replaces a config file that may be the user's own, which
// stays readable, or one Iskro keeps for itself.
func rewriteConfigFile(path string, data []byte, perm os.FileMode) error {
	if path == GlobalConfigData() || path == cleanLoginsPath() {
		return WriteStateFile(path, data, perm)
	}
	if old, err := fsext.ReadFile(path); err == nil && vault.Sealed(old) {
		return WriteStateFile(path, data, perm)
	}
	return atomicWriteFile(path, data, perm)
}

// ApplyVault encrypts or decrypts the state files at paths as the passcode
// asks for. Missing files are skipped.
func ApplyVault(ctx context.Context, paths ...string) error {
	var errs []error
	for _, path := range paths {
		errs = append(errs, applyVault(ctx, path))
	}
	return errors.Join(errs...)
}

func applyVault(ctx context.Context, path string) error {
	// Without a lock file first: most calls have nothing to do.
	data, err := fsext.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) || err == nil && vault.Sealed(data) == vault.On() {
		return nil
	}
	if err != nil {
		return err
	}
	lockCtx, cancel := context.WithTimeout(ctx, configLockDeadline)
	defer cancel()
	release, err := lock.File(lockCtx, path+".lock")
	if err != nil {
		return fmt.Errorf("acquire config lock: %w", err)
	}
	defer release()
	if data, err = ReadStateFile(path); err != nil {
		return err
	}
	return WriteStateFile(path, data, 0o600)
}
