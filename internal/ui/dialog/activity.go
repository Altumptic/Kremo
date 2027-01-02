package dialog

import (
	"image/color"
	"path/filepath"
	"strings"
	"time"

	"charm.land/bubbles/v2/help"
	"charm.land/bubbles/v2/key"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	uv "github.com/charmbracelet/ultraviolet"

	"github.com/Altumptic/Iskro/internal/activity"
	"github.com/Altumptic/Iskro/internal/home"
	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/Altumptic/Iskro/internal/ui/calendar"
	"github.com/Altumptic/Iskro/internal/ui/common"
	"github.com/Altumptic/Iskro/internal/ui/styles"
)

// ActivityID is the identifier for the activity dialog.
const ActivityID = "activity"

// Activity is a dialog with a calendar of what was used each day.
type Activity struct {
	com  *common.Common
	help help.Model
	all  bool
	// year is the calendar year shown, or zero for the one that ends today.
	year   int
	metric activity.Metric
	// report is nil until it is loaded, and stays while another one loads.
	report  *activity.Report
	problem string
	day     time.Time

	keyMap struct {
		Scope  key.Binding
		Metric key.Binding
		Move   key.Binding
		Year   key.Binding
		Switch key.Binding
		Close  key.Binding
	}
}

var _ Dialog = (*Activity)(nil)

// NewActivity creates the activity dialog. Its report comes with [Activity.SetReport].
func NewActivity(com *common.Common) *Activity {
	a := &Activity{com: com, metric: activity.MetricTokens, help: help.New()}
	a.help.Styles = com.Styles.DialogHelpStyles()
	a.keyMap.Scope = key.NewBinding(key.WithKeys("tab", "shift+tab"), key.WithHelp("tab", i18n.T("all projects")))
	a.keyMap.Metric = key.NewBinding(key.WithKeys("enter", "space"), key.WithHelp("enter", i18n.T("measure")))
	a.keyMap.Move = key.NewBinding(key.WithKeys("left", "right", "up", "down"), key.WithHelp("←↑↓→", i18n.T("day")))
	a.keyMap.Year = key.NewBinding(key.WithKeys("[", "]", "pgup", "pgdown", "х", "ї"), key.WithHelp("[ ]", i18n.T("year")))
	a.keyMap.Switch = key.NewBinding(key.WithKeys("o", "щ"), key.WithHelp("o", i18n.T("turn off")))
	a.keyMap.Close = CloseKey()
	return a
}

// ID implements [Dialog].
func (a *Activity) ID() string { return ActivityID }

// off reports whether the user does not want the activity to be kept.
func (a *Activity) off() bool {
	cfg := a.com.Config()
	return cfg != nil && cfg.Options != nil && cfg.Options.DisableActivity
}

// SetReport shows what was loaded, unless something else was asked for since.
func (a *Activity) SetReport(all bool, year int, report activity.Report, err error) {
	if all != a.all || year != a.year {
		return
	}
	if err != nil {
		a.report, a.problem = nil, i18n.Say(err.Error())
		return
	}
	a.report, a.problem = &report, ""
	if a.day.Before(calendar.First(report)) || a.day.After(calendar.Last(report)) {
		a.day = calendar.Last(report)
	}
}

// HandleMsg implements [Dialog].
func (a *Activity) HandleMsg(msg tea.Msg) Action {
	press, ok := msg.(tea.KeyPressMsg)
	if !ok {
		return nil
	}
	switch {
	case key.Matches(press, a.keyMap.Close):
		return ActionClose{}
	case key.Matches(press, a.keyMap.Switch):
		return ActionSwitchActivity{On: a.off()}
	case a.off():
		return nil
	case key.Matches(press, a.keyMap.Scope):
		a.all = !a.all
		return ActionLoadActivity{All: a.all, Year: a.year}
	case key.Matches(press, a.keyMap.Year):
		return a.turn(press.String())
	case key.Matches(press, a.keyMap.Metric):
		next := 0
		for i, metric := range activity.Metrics {
			if metric == a.metric {
				next = (i + 1) % len(activity.Metrics)
			}
		}
		a.metric = activity.Metrics[next]
	case key.Matches(press, a.keyMap.Move):
		a.move(press.String())
	}
	return nil
}

// turn goes to an earlier or a later year.
func (a *Activity) turn(key string) Action {
	if a.report == nil {
		return nil
	}
	now := time.Now()
	year := activity.Later(a.year, now)
	if key == "[" || key == "pgup" || key == "х" {
		if year = a.report.Earlier(a.year, now); year == 0 {
			return nil
		}
	}
	if year == a.year {
		return nil
	}
	a.year = year
	return ActionLoadActivity{All: a.all, Year: year}
}

// move chooses another day, staying within the calendar.
func (a *Activity) move(direction string) {
	if a.report == nil {
		return
	}
	step := map[string]int{"left": -7, "right": 7, "up": -1, "down": 1}[direction]
	day := a.day.AddDate(0, 0, step)
	if day.Before(calendar.First(*a.report)) || day.After(calendar.Last(*a.report)) {
		return
	}
	a.day = day
}

// calendarStyle takes the calendar's colors from the theme.
func calendarStyle(t *styles.Styles) calendar.Style {
	return calendar.Style{
		Levels:   t.Activity,
		Selected: lipgloss.NewStyle().Reverse(true).Bold(true).Foreground(foreground(t.Dialog.PrimaryText)),
		Text:     t.Dialog.NormalItem.UnsetPadding().UnsetMargins(),
		Quiet:    t.Dialog.SecondaryText.UnsetPadding().UnsetMargins(),
		Strong:   t.Dialog.PrimaryText.UnsetPadding().UnsetMargins().Bold(true),
	}
}

func foreground(s lipgloss.Style) color.Color { return s.GetForeground() }

// Draw implements [Dialog].
func (a *Activity) Draw(scr uv.Screen, area uv.Rectangle) *tea.Cursor {
	t := a.com.Styles
	frame := t.Dialog.View.GetHorizontalFrameSize()
	width := max(0, min(calendar.Width+frame+2, area.Dx()-t.Dialog.View.GetHorizontalBorderSize()))
	inner := max(0, width-frame-2)

	rc := NewRenderContext(t, width)
	rc.Title = i18n.T("Activity")
	rc.TitleInfo = a.scopeView()
	rc.Help = renderDialogHelp(t, &a.help, a, width-frame)
	room := area.Dy() - t.Dialog.View.GetVerticalBorderSize() - rc.ChromeHeight()
	// A low terminal needs the lines around the calendar for the calendar.
	gap := 0
	if room > 20 {
		gap = 1
	}
	rc.AddPart(lipgloss.NewStyle().Padding(gap, 1).Render(a.body(calendarStyle(t), inner, room-2*gap)))
	DrawCenter(scr, area, rc.Render())
	return nil
}

func (a *Activity) scopeView() string {
	t := a.com.Styles
	here, all := t.Radio.On, t.Radio.Off
	if a.all {
		here, all = all, here
	}
	return here.Padding(0, 1).Render() + t.Radio.Label.Render(i18n.T("This project")) + "  " +
		all.Padding(0, 1).Render() + t.Radio.Label.Render(i18n.T("All projects"))
}

// body draws as many of the parts as there is room for, the calendar first.
func (a *Activity) body(s calendar.Style, width, room int) string {
	switch {
	case a.off():
		return s.Text.Width(width).Render(i18n.T("Activity is off: Iskro does not keep what requests use. What was kept before is still on this computer."))
	case a.problem != "":
		return s.Text.Width(width).Render(a.problem)
	case a.report == nil:
		return s.Quiet.Render(i18n.T("Adding up..."))
	}
	r := *a.report
	legend := s.Legend() + "   " + s.Strong.Render(calendar.MetricName(a.metric))
	parts := []string{
		a.period(s, r),
		s.Calendar(r, a.metric, a.day, width),
		legend,
		"",
		s.Day(r, a.day),
		"",
		s.Summary(r, width),
		s.Ever(r, width),
	}
	out := lipgloss.NewStyle().MaxWidth(width).Render(strings.Join(parts, "\n"))
	add := func(title string, rows []calendar.Row) {
		limit := min(5, room-lipgloss.Height(out)-2)
		if text := s.Ranking(title, rows, a.metric, width, limit); text != "" {
			out += "\n\n" + text
		}
	}
	if a.all {
		rows := make([]calendar.Row, len(r.Projects))
		for i, p := range r.Projects {
			rows[i] = calendar.Row{Name: home.Short(filepath.ToSlash(p.Path)), Totals: p.Totals}
		}
		add(i18n.T("Projects"), rows)
	}
	rows := make([]calendar.Row, len(r.Models))
	for i, m := range r.Models {
		rows[i] = calendar.Row{Name: ModelTitle(a.com.Config(), m.Provider, m.Model), Totals: m.Totals}
	}
	add(i18n.T("Models"), rows)
	return lipgloss.NewStyle().MaxHeight(max(1, room)).Render(out)
}

// period names the year shown, with arrows to where there is more.
func (a *Activity) period(s calendar.Style, r activity.Report) string {
	arrow := func(text string, on bool) string {
		if on {
			return s.Strong.Render(text)
		}
		return s.Levels[0].Render(text)
	}
	return arrow("‹", r.Earlier(a.year, time.Now()) != 0) + " " + s.Strong.Render(calendar.Period(a.year)) + " " + arrow("›", a.year != 0)
}

// ShortHelp implements [help.KeyMap].
func (a *Activity) ShortHelp() []key.Binding {
	if a.off() {
		on := a.keyMap.Switch
		on.SetHelp("o", i18n.T("turn on"))
		return []key.Binding{on, a.keyMap.Close}
	}
	scope := a.keyMap.Scope
	if a.all {
		scope.SetHelp("tab", i18n.T("this project"))
	}
	return []key.Binding{a.keyMap.Move, a.keyMap.Year, a.keyMap.Metric, scope, a.keyMap.Switch, a.keyMap.Close}
}

// FullHelp implements [help.KeyMap].
func (a *Activity) FullHelp() [][]key.Binding { return [][]key.Binding{a.ShortHelp()} }
