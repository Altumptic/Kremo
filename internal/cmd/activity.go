package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/term"
	"github.com/spf13/cobra"

	"github.com/Altumptic/Iskro/internal/activity"
	"github.com/Altumptic/Iskro/internal/brand"
	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/db"
	"github.com/Altumptic/Iskro/internal/home"
	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/Altumptic/Iskro/internal/stringext"
	"github.com/Altumptic/Iskro/internal/ui/calendar"
	"github.com/Altumptic/Iskro/internal/ui/dialog"
)

var activityCmd = &cobra.Command{
	Use:   "activity",
	Short: "Show a calendar of tokens and costs by day",
	Long:  "Show a calendar of how much was used each day, with the busiest models and projects. What deleted sessions used stays counted.",
	Example: `
# This project over the last year
iskro activity

# An earlier year
iskro activity --year 2026

# Every project, by cost
iskro activity --all --by cost

# As data for a script
iskro activity --all --json
  `,
	Args: cobra.NoArgs,
	RunE: runActivity,
}

func init() {
	activityCmd.Flags().Bool("all", false, "Count every project opened with Iskro")
	activityCmd.Flags().Int("days", activity.DefaultDays, "How many days back to look")
	activityCmd.Flags().Int("year", 0, "Show this calendar year")
	activityCmd.MarkFlagsMutuallyExclusive("year", "days")
	activityCmd.Flags().String("by", string(activity.MetricTokens), "What to measure days by: tokens, cost or requests")
	activityCmd.Flags().Bool("json", false, "Print the data as JSON")
}

func runActivity(cmd *cobra.Command, _ []string) error {
	all, _ := cmd.Flags().GetBool("all")
	days, _ := cmd.Flags().GetInt("days")
	year, _ := cmd.Flags().GetInt("year")
	by, _ := cmd.Flags().GetString("by")
	asJSON, _ := cmd.Flags().GetBool("json")
	dataDir, _ := cmd.Flags().GetString("data-dir")
	if days < 1 || days > activity.MaxDays {
		return fmt.Errorf("--days must be from 1 to %d", activity.MaxDays)
	}
	var until time.Time
	if cmd.Flags().Changed("year") {
		now := time.Now()
		if year < 2000 || year > now.Year() {
			return fmt.Errorf("--year must be from 2000 to %d", now.Year())
		}
		days, until = activity.Year(year, now)
	}
	metric := activity.Metric(by)
	if !slices.Contains(activity.Metrics, metric) {
		return errors.New("--by must be tokens, cost or requests")
	}
	cwd, err := ResolveCwd(cmd)
	if err != nil {
		return err
	}
	store, err := config.Init(cmd.Context(), cwd, dataDir, false)
	if err != nil {
		return fmt.Errorf("failed to initialize config: %w", err)
	}
	cfg := store.Config()

	var report activity.Report
	dir := cfg.Options.DataDirectory
	// Looking at a folder Iskro never worked in must not leave data there.
	if _, statErr := os.Stat(filepath.Join(dir, "iskro.db")); statErr == nil {
		conn, err := db.Connect(cmd.Context(), dir)
		if err != nil {
			return fmt.Errorf("failed to connect to database: %w", err)
		}
		defer func() { _ = db.Release(dir) }()
		report, err = activity.NewService(conn).Report(cmd.Context(), activity.Options{Days: days, Until: until, All: all, Path: store.WorkingDir(), DataDir: dir})
		if err != nil {
			return err
		}
	} else if all {
		if report, err = activity.ReportAll(cmd.Context(), days, until); err != nil {
			return err
		}
	}

	if asJSON {
		out := json.NewEncoder(cmd.OutOrStdout())
		out.SetIndent("", "  ")
		return out.Encode(report)
	}
	if cfg.Options.DisableActivity {
		fmt.Fprintln(cmd.ErrOrStderr(), i18n.T("Activity is off: Iskro does not keep what requests use. What was kept before is still on this computer."))
	}
	if report.Ever.Days == 0 {
		fmt.Fprintln(cmd.OutOrStdout(), i18n.T("No activity yet."))
		return nil
	}

	color := term.IsTerminal(os.Stdout.Fd()) && os.Getenv("NO_COLOR") == ""
	width := calendar.Width
	if w, _, err := term.GetSize(os.Stdout.Fd()); err == nil && w > 0 {
		width = min(width, w-1)
	}
	lipgloss.Fprintln(cmd.OutOrStdout(), renderActivity(cfg, report, metric, all, color, width))
	return nil
}

// renderActivity draws a report for the command line.
func renderActivity(cfg *config.Config, r activity.Report, metric activity.Metric, all, color bool, width int) string {
	s := calendar.Style{Plain: true}
	if color {
		s = calendar.Style{Quiet: brand.Quiet, Strong: lipgloss.NewStyle().Bold(true)}
		// Shades of the brand's red that read on a light and a dark
		// background alike.
		for i, shade := range []string{"#7d7d7d", "#8f5a5e", "#a8434b", "#bc2e39", "#e5202f"} {
			s.Levels[i] = lipgloss.NewStyle().Foreground(lipgloss.Color(shade))
		}
		s.Levels[0] = s.Levels[0].Faint(true)
	}
	parts := []string{
		s.Calendar(r, metric, time.Time{}, width),
		s.Legend() + "   " + s.Strong.Render(calendar.MetricName(metric)),
		"",
		s.Summary(r, width),
		s.Ever(r, width),
	}
	if all {
		rows := make([]calendar.Row, len(r.Projects))
		for i, p := range r.Projects {
			rows[i] = calendar.Row{Name: stringext.Printable(home.Short(filepath.ToSlash(p.Path))), Totals: p.Totals}
		}
		parts = append(parts, "", s.Ranking(i18n.T("Projects"), rows, metric, width, 10))
	}
	rows := make([]calendar.Row, len(r.Models))
	for i, m := range r.Models {
		rows[i] = calendar.Row{Name: stringext.Printable(dialog.ModelTitle(cfg, m.Provider, m.Model)), Totals: m.Totals}
	}
	parts = append(parts, "", s.Ranking(i18n.T("Models"), rows, metric, width, 10))
	if len(r.Unread) > 0 {
		parts = append(parts, "", fmt.Sprintf(i18n.T("Could not be read: %s"), stringext.Printable(strings.Join(r.Unread, ", "))))
	}
	return strings.Join(parts, "\n")
}
