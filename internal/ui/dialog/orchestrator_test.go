package dialog

import (
	"errors"
	"fmt"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"charm.land/catwalk/v3/pkg/catwalk"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Kremo/internal/activity"
	"github.com/Altumptic/Kremo/internal/i18n"
)

func TestPriceNote(t *testing.T) {
	brain := catwalk.Pricing{Input: 5, Output: 25}
	at := func(ratio float64) catwalk.Pricing {
		return catwalk.Pricing{Input: 5 / ratio, Output: 25 / ratio}
	}
	require.Equal(t, " (20 times cheaper)", priceNote(brain, at(20)))
	require.Equal(t, " (2.5 times cheaper)", priceNote(brain, at(2.6)))
	require.Equal(t, " (free)", priceNote(brain, catwalk.Pricing{}))
	require.Empty(t, priceNote(brain, at(1.2)), "a small difference is not worth a word")
	require.Empty(t, priceNote(catwalk.Pricing{}, brain))

	i18n.Use("uk")
	t.Cleanup(func() { i18n.Use("en") })
	require.Equal(t, " (у 21 раз дешевше)", priceNote(brain, at(21)))
	require.Equal(t, " (у 3 рази дешевше)", priceNote(brain, at(3)))
	require.Equal(t, " (у 12 разів дешевше)", priceNote(brain, at(12)))
	require.Equal(t, " (у 2.5 раза дешевше)", priceNote(brain, at(2.5)))
}

func TestActivityDialog(t *testing.T) {
	t.Parallel()
	com := newPickerTestCommon()
	cfg := com.Config()
	com.Workspace = &modelsTestWorkspace{cfg: cfg}
	a := NewActivity(com)
	screen := func(width, height int) string {
		scr := uv.NewScreenBuffer(width, height)
		a.Draw(scr, scr.Bounds())
		return ansi.Strip(scr.Render())
	}
	press := func(code rune) Action { return a.HandleMsg(tea.KeyPressMsg{Code: code}) }
	require.Contains(t, screen(140, 40), "Adding up...")
	press(tea.KeyLeft) // Nothing to move in yet.

	report := activity.Report{
		From: "2026-03-05", To: "2027-03-10",
		Days:     []activity.Day{{Date: "2027-03-03", Totals: activity.Totals{Tokens: 1500, Requests: 2}}},
		Total:    activity.Totals{Tokens: 1500, Requests: 2},
		Models:   []activity.Part{{Provider: "p", Model: "brain-model", Totals: activity.Totals{Tokens: 1500}}},
		Projects: []activity.Project{{Path: "some-project", Totals: activity.Totals{Tokens: 1500}}},
	}
	a.SetReport(true, 0, report, nil)
	require.Contains(t, screen(140, 40), "Adding up...", "a report of another scope is not shown")
	a.SetReport(false, 0, report, nil)
	text := screen(140, 40)
	require.Contains(t, text, "Wed, 10 March  no activity")
	require.Contains(t, text, "brain-model")
	require.NotContains(t, text, "some-project")

	press(tea.KeyLeft)
	require.Contains(t, screen(140, 40), "Wed, 3 March  1.5K tokens, $0.00, requests: 2")
	press(tea.KeyRight)
	press(tea.KeyRight)
	require.Equal(t, time.Date(2027, 3, 10, 0, 0, 0, 0, time.UTC), a.day, "days to come can't be chosen")

	press(tea.KeyEnter)
	require.Equal(t, activity.MetricCost, a.metric)
	require.Equal(t, ActionLoadActivity{All: true}, press(tea.KeyTab))
	a.SetReport(true, 0, report, nil)
	require.Contains(t, screen(140, 40), "some-project")

	// Earlier years are there as soon as something was used in them.
	require.Nil(t, press('['), "nothing is older")
	report.Ever = activity.Ever{First: "2024-06-01", Days: 9, Total: activity.Totals{Tokens: 7000}}
	a.SetReport(true, 0, report, nil)
	require.Contains(t, screen(140, 40), "Since 1 June 2024: 7K")
	year := time.Now().Year() - 1
	require.Equal(t, ActionLoadActivity{All: true, Year: year}, press('['))
	require.Nil(t, a.HandleMsg(nil))
	old := report
	old.From, old.To = fmt.Sprintf("%d-01-01", year), fmt.Sprintf("%d-12-31", year)
	a.SetReport(true, 0, report, nil)
	require.NotContains(t, screen(140, 40), fmt.Sprint("‹ ", year, " ›\n"), "a report of another year is not shown")
	a.SetReport(true, year, old, nil)
	require.Contains(t, screen(140, 40), fmt.Sprintf("‹ %d ›", year))
	require.Equal(t, year, a.day.Year())
	for range 60 {
		press(tea.KeyLeft)
		screen(60, 30)
	}
	require.Equal(t, year, a.day.Year())
	require.Equal(t, time.January, a.day.Month(), "a narrow calendar moves along with the day")
	require.Equal(t, ActionLoadActivity{All: true}, press(']'))

	// Switched off, it only offers to be switched on.
	require.Equal(t, ActionSwitchActivity{On: false}, press('o'))
	cfg.Options.DisableActivity = true
	require.Contains(t, screen(140, 40), "Activity is off")
	require.Equal(t, ActionSwitchActivity{On: true}, press('o'))
	require.Nil(t, press(tea.KeyTab))
	cfg.Options.DisableActivity = false

	// Every size draws something and nothing panics.
	for width := 10; width < 140; width += 13 {
		for height := 3; height < 40; height += 5 {
			screen(width, height)
		}
	}
	a.SetReport(true, 0, report, errors.New("out of reach"))
	require.Contains(t, screen(100, 30), "out of reach")
}
