package cmd

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/spf13/cobra"
	"github.com/spf13/pflag"
	"github.com/stretchr/testify/require"
)

// Everything the help shows has a Ukrainian text, and nothing translated was
// removed or reworded in English since.
func TestHelpIsUkrainian(t *testing.T) {
	t.Parallel()

	commands, flags, comments := map[string]bool{}, map[string]bool{}, map[string]bool{}
	var walk func(c *cobra.Command)
	walk = func(c *cobra.Command) {
		if c.Hidden && c != logoutCmd {
			return
		}
		commands[c.CommandPath()] = true
		visit := func(f *pflag.Flag) {
			if !f.Hidden && f.Name != "version" && (f.Name != "help" || c == rootCmd) {
				flags[f.Usage] = true
			}
		}
		c.LocalNonPersistentFlags().VisitAll(visit)
		c.PersistentFlags().VisitAll(visit)
		for line := range strings.SplitSeq(c.Example, "\n") {
			if line = strings.TrimSpace(line); strings.HasPrefix(line, "# ") {
				comments[line] = true
			}
		}
		for _, sub := range c.Commands() {
			walk(sub)
		}
	}
	walk(rootCmd)

	for path := range commands {
		require.Contains(t, ukCommands, path)
	}
	for path := range ukCommands {
		if path != "iskro help" && !strings.HasPrefix(path, "iskro completion") {
			require.Contains(t, commands, path)
		}
	}
	for usage := range flags {
		require.Contains(t, ukFlags, usage)
	}
	for usage := range ukFlags {
		if usage != "disable completion descriptions" {
			require.Contains(t, flags, usage)
		}
	}
	for comment := range comments {
		require.Contains(t, ukComments, comment)
	}
	for comment := range ukComments {
		require.Contains(t, comments, comment)
	}
}

func TestUkrainianHelpTitles(t *testing.T) {
	t.Parallel()

	path := filepath.Join(t.TempDir(), "out")
	file, err := os.Create(path)
	require.NoError(t, err)
	out := ukrainianHelp{file}
	for _, text := range []string{"\n  \x1b[1mFLAGS\x1b[m  \n", "iskro [command] [--flags]\n", "set FLAGS\n"} {
		n, err := out.Write([]byte(text))
		require.NoError(t, err)
		require.Len(t, text, n)
	}
	_, err = io.WriteString(out, "USAGE\n")
	require.NoError(t, err)
	require.NoError(t, file.Close())
	data, err := os.ReadFile(path)
	require.NoError(t, err)
	require.Equal(t, "\n  \x1b[1mОПЦІЇ\x1b[m  \n"+"iskro [команда] [--опції]\nset FLAGS\nВИКОРИСТАННЯ\n", string(data))
}

func TestSavedLanguage(t *testing.T) {
	settings, data := t.TempDir(), t.TempDir()
	t.Setenv("ISKRO_GLOBAL_CONFIG", settings)
	t.Setenv("ISKRO_GLOBAL_DATA", data)

	require.Empty(t, savedLanguage())
	require.NoError(t, os.WriteFile(filepath.Join(settings, "iskrorc"), []byte("option debug true\noption language uk\n"), 0o600))
	require.Equal(t, "uk", savedLanguage())
	require.NoError(t, os.WriteFile(filepath.Join(data, "iskro.json"), []byte(`{"options":{"language":"en"}}`), 0o600))
	require.Equal(t, "en", savedLanguage())
}

func TestUkrainianFiles(t *testing.T) {
	t.Parallel()

	for count, word := range map[int]string{1: "файл", 2: "файли", 5: "файлів", 11: "файлів", 12: "файлів", 21: "файл", 23: "файли"} {
		require.Equal(t, word, ukrainianFiles(count))
	}
}

// The statistics page asks for its texts by hand, so none may be missing.
func TestStatsPageIsUkrainian(t *testing.T) {
	i18n.Use("uk")
	t.Cleanup(func() { i18n.Use("en") })

	path := filepath.Join(t.TempDir(), "index.html")
	require.NoError(t, generateHTML(&Stats{}, nil, "iskro", "me", path))
	page, err := os.ReadFile(path)
	require.NoError(t, err)
	require.Contains(t, string(page), `<html lang="uk">`)
	require.Contains(t, string(page), "Статистика використання")
	for _, text := range statsTexts {
		require.NotEqual(t, text, i18n.T(text))
	}
}
