package cmd

import (
	"context"
	"fmt"
	"os"
	"path/filepath"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/tempdir"
)

// cleanDir is the scratch directory a --clean start keeps its config and
// data in, and removeCleanDir removes it; Execute calls it on the way out.
var (
	cleanDir       string
	removeCleanDir = func() {}
)

// startClean points every place Iskro keeps its own config and data at a
// fresh scratch directory and turns on clean mode, so nothing the user has
// set up is read: no config, plugins, skills, context files, custom
// commands, or saved sessions. Provider logins are the exception, so a clean
// start stays signed in. The settings live in the environment so an Iskro the
// agent runs starts clean too.
func startClean() error {
	dir, remove, err := tempdir.Make("iskro-clean-")
	if err != nil {
		return fmt.Errorf("failed to create a scratch directory for --clean: %w", err)
	}
	cleanDir, removeCleanDir = dir, remove
	// Stay signed in: copy just the saved provider logins over, with the
	// definitions of providers a plugin adds, before the global paths move
	// to the scratch directory.
	if err := config.CopyLogins(context.Background(), config.GlobalConfigData(), filepath.Join(dir, "data", "iskro.json")); err != nil {
		return fmt.Errorf("failed to carry provider logins into --clean: %w", err)
	}
	for key, value := range map[string]string{
		"ISKRO_CLEAN":         "true",
		"ISKRO_GLOBAL_CONFIG": filepath.Join(dir, "config"),
		"ISKRO_GLOBAL_DATA":   filepath.Join(dir, "data"),
		"ISKRO_CACHE_DIR":     filepath.Join(dir, "cache"),
		"ISKRO_SKILLS_DIR":    filepath.Join(dir, "skills"),
		"ISKRO_DATA_DIR":      filepath.Join(dir, "project"),
		// A shared server runs with its own config, so a clean start
		// always runs on its own.
		"ISKRO_CLIENT_SERVER": "false",
	} {
		if err := os.Setenv(key, value); err != nil {
			return fmt.Errorf("failed to set up --clean: %w", err)
		}
	}
	return nil
}
