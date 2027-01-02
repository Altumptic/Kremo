package calendar

import (
	"strings"
	"testing"
	"time"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/activity"
)

func report() activity.Report {
	day := func(date string, tokens int64) activity.Day {
		return activity.Day{Date: date, Totals: activity.Totals{Tokens: tokens, Requests: 1, Cost: 0.001}}
	}
	return activity.Report{
		From: "2026-03-05", To: "2027-03-10", // A Wednesday.
		Days:  []activity.Day{day("2027-03-01", 10), day("2027-03-08", 1000), day("2027-03-10", 400)},
		Total: activity.Totals{Tokens: 1410, Cost: 2.5, Requests: 3}, Streak: 1, LongestStreak: 1, Saved: 1.25,
	}
}

func TestCalendarPutsDaysInTheirPlaces(t *testing.T) {
	t.Parallel()
	text := Style{Plain: true}.Calendar(report(), activity.MetricTokens, time.Time{}, gutter+cell*4)
	lines := strings.Split(text, "\n")
	require.Len(t, lines, 8)
	require.Contains(t, lines[0], "Mar")
	require.Equal(t, "Mo · · ░ █", lines[1], "the first and the eighth are Mondays")
	require.Equal(t, "We · · · ▒", lines[3])
	require.Equal(t, "   · · ·", lines[4], "days to come are left out")
}

func TestCalendarFitsItsWidth(t *testing.T) {
	t.Parallel()
	require.Empty(t, Style{}.Calendar(report(), activity.MetricTokens, time.Time{}, 3))
	for width := 5; width < 130; width++ {
		for _, line := range strings.Split(Style{}.Calendar(report(), activity.MetricCost, time.Time{}, width), "\n") {
			require.LessOrEqual(t, ansi.StringWidth(line), width)
		}
		for _, line := range strings.Split(Style{}.Ranking("Models", []Row{{Name: "a model with quite a long name", Totals: activity.Totals{Tokens: 5}}}, activity.MetricTokens, width, 5), "\n") {
			require.LessOrEqual(t, lipgloss.Width(line), width)
		}
	}
	require.Equal(t, maxWeeks, Weeks(Width))
}

func TestTexts(t *testing.T) {
	t.Parallel()
	s := Style{}
	day := time.Date(2027, 3, 8, 0, 0, 0, 0, time.UTC)
	require.Equal(t, "Mon, 8 March  1K tokens, <$0.01, requests: 1", s.Day(report(), day))
	require.Equal(t, "Sun, 7 March  no activity", s.Day(report(), day.AddDate(0, 0, -1)))
	require.Contains(t, s.Summary(report(), 200), "Saved ≈$1.25")
	require.Greater(t, lipgloss.Height(s.Summary(report(), 30)), 1)
}
