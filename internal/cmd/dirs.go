package cmd

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Kremo/internal/brand"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/stringext"
	"github.com/charmbracelet/x/term"
	"github.com/spf13/cobra"
)

var dirsCmd = &cobra.Command{
	Use:   "dirs",
	Short: "Show config and data directories",
	Long: `Show where Kremo stores its configuration and data,
including any project-level config files discovered
from the current directory up to the project root.`,
	Example: `
# Show all directories
kremo dirs
  `,
	Run: func(cmd *cobra.Command, args []string) {
		entries := collectDirs(cmd)
		if term.IsTerminal(os.Stdout.Fd()) {
			printDirs(cmd, entries)
			return
		}
		for _, e := range entries {
			fmt.Fprintln(cmd.OutOrStdout(), e)
		}
	},
}

func collectDirs(cmd *cobra.Command) []string {
	var dirs []string

	dirs = append(dirs, filepath.Dir(config.GlobalConfig()))
	dirs = append(dirs, filepath.Dir(config.GlobalConfigData()))

	cwd, err := ResolveCwd(cmd)
	if err != nil {
		return dirs
	}

	for _, p := range config.ProjectConfigs(cwd) {
		d := filepath.Dir(p)
		if !filepath.IsAbs(d) {
			d = filepath.Join(cwd, d)
		}
		// Skip global paths, already shown.
		if d == filepath.Dir(config.GlobalConfig()) || d == filepath.Dir(config.GlobalConfigData()) {
			continue
		}
		dirs = append(dirs, d)
	}

	return dirs
}

func printDirs(cmd *cobra.Command, dirs []string) {
	labelStyle := lipgloss.NewStyle().Bold(true).Foreground(brand.Red)

	labels := make([]string, len(dirs))
	longest := 0
	for i := range dirs {
		l := dirLabel(i)
		labels[i] = l + ":"
		if lipgloss.Width(labels[i]) > longest {
			longest = lipgloss.Width(labels[i])
		}
	}

	for i, d := range dirs {
		lipgloss.Println(labelStyle.Render(labels[i]) +
			strings.Repeat(" ", longest-lipgloss.Width(labels[i])) +
			" " + stringext.Printable(d))
	}

	lipgloss.Println(brand.Quiet.Render(i18n.T("Configs merge from top to bottom")))
}

func dirLabel(i int) string {
	switch i {
	case 0:
		return i18n.T("Config")
	case 1:
		return i18n.T("Data")
	default:
		return i18n.T("Project")
	}
}
