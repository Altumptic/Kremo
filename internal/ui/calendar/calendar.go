// Package calendar draws the activity of a project or of all of them as text,
// for the terminal interface and for the command line.
package calendar

import (
	"fmt"
	"strings"
	"time"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/Altumptic/Iskro/internal/activity"
	"github.com/Altumptic/Iskro/internal/i18n"
)

// Style is how the parts of a calendar look.
type Style struct {
	// Levels color the days, from an empty one to the busiest.
	Levels [activity.Levels + 1]lipgloss.Style
	// Selected marks the chosen day on top of its level.
	Selected lipgloss.Style
	Text     lipgloss.Style
	Quiet    lipgloss.Style
	Strong   lipgloss.Style
	// Plain tells days apart by their shape, for output without color.
	Plain bool
}

// shades are the days of a plain calendar, and a colored one uses its first
// and last shape only.
var shades = [activity.Levels + 1]string{"·", "░", "▒", "▓", "█"}

const (
	cell     = 2 // A day and the space after it.
	gutter   = 3 // The names of the weekdays.
	maxWeeks = 53
)

// Width is how wide a calendar of a whole year is.
const Width = gutter + cell*maxWeeks

var (
	monthsShort = []string{"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"}
	// monthsOf follow the number of a day.
	monthsOf = []string{"January", "February", "March", "April", "May ", "June", "July", "August", "September", "October", "November", "December"}
	weekdays = []string{"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"}
)

// DayName writes a day like "Mon, 1 February".
func DayName(day time.Time) string {
	return fmt.Sprintf("%s, %d %s", i18n.T(weekdays[day.Weekday()]), day.Day(), strings.TrimSpace(i18n.T(monthsOf[day.Month()-1])))
}

// days indexes a report's days by date.
func days(r activity.Report) map[string]activity.Totals {
	out := make(map[string]activity.Totals, len(r.Days))
	for _, d := range r.Days {
		out[d.Date] = d.Totals
	}
	return out
}

// Last returns the last day of a report.
func Last(r activity.Report) time.Time {
	day, err := time.Parse(time.DateOnly, r.To)
	if err != nil {
		return time.Now()
	}
	return day
}

// Weeks returns how many weeks fit into width.
func Weeks(width int) int { return max(0, min(maxWeeks, (width+1-gutter)/cell)) }

// monday returns the first day of a day's week.
func monday(day time.Time) time.Time {
	return day.AddDate(0, 0, -(int(day.Weekday())+6)%7)
}

// First returns the first day to choose in a report: that of its period, which
// may be longer than the calendar.
func First(r activity.Report) time.Time {
	first := monday(Last(r)).AddDate(0, 0, -7*(maxWeeks-1))
	if from, err := time.Parse(time.DateOnly, r.From); err == nil && from.After(first) {
		return from
	}
	return first
}

// start returns the first day shown in width, a Monday. The last week of the
// report ends the calendar, unless the selected day is too long before it.
func start(r activity.Report, selected time.Time, width int) time.Time {
	first := monday(Last(r)).AddDate(0, 0, -7*max(0, Weeks(width)-1))
	if !selected.IsZero() && selected.Before(first) {
		return monday(selected)
	}
	return first
}

// Calendar draws one column a week and one row a weekday, with the months
// above. Selected may be zero. It returns nothing when not a single week fits.
func (s Style) Calendar(r activity.Report, metric activity.Metric, selected time.Time, width int) string {
	weeks := Weeks(width)
	if weeks == 0 {
		return ""
	}
	byDate := days(r)
	values := make([]float64, 0, len(byDate))
	first, last := start(r, selected, width), Last(r)
	for day := first; !day.After(last); day = day.AddDate(0, 0, 1) {
		values = append(values, metric.Value(byDate[day.Format(time.DateOnly)]))
	}
	scale := activity.Scale(values)
	chosen := ""
	if !selected.IsZero() {
		chosen = selected.Format(time.DateOnly)
	}

	from, _ := time.Parse(time.DateOnly, r.From)

	lines := make([]string, 0, 8)
	lines = append(lines, s.Quiet.Render(strings.Repeat(" ", gutter)+monthLine(first, weeks)))
	for row := range 7 {
		var b strings.Builder
		name := ""
		if row%2 == 0 && row < 6 {
			name = i18n.T(weekdays[(row+1)%7])
		}
		b.WriteString(s.Quiet.Render(pad(ansi.Truncate(name, gutter-1, ""), gutter)))
		for week := range weeks {
			day := first.AddDate(0, 0, 7*week+row)
			if day.After(last) {
				break
			}
			if week > 0 {
				b.WriteString(" ")
			}
			if week == 0 && day.Before(from) {
				b.WriteString(" ")
				continue
			}
			date := day.Format(time.DateOnly)
			b.WriteString(s.day(scale(metric.Value(byDate[date])), date == chosen))
		}
		lines = append(lines, b.String())
	}
	return strings.Join(lines, "\n")
}

func (s Style) day(level int, selected bool) string {
	shape := "■"
	if s.Plain {
		shape = shades[level]
	}
	style := s.Levels[level]
	if selected {
		style = s.Selected
	}
	return style.Render(shape)
}

// monthLine names a month above the first week that starts in it, where the
// name has room.
func monthLine(first time.Time, weeks int) string {
	line := []rune(strings.Repeat(" ", weeks*cell+gutter))
	free := 0
	for week := range weeks {
		day := first.AddDate(0, 0, 7*week)
		if week > 0 && day.Month() == first.AddDate(0, 0, 7*(week-1)).Month() {
			continue
		}
		// A month that is nearly over would push out the next one's name.
		if week == 0 && first.AddDate(0, 0, 14).Month() != day.Month() {
			continue
		}
		name := []rune(i18n.T(monthsShort[day.Month()-1]))
		at := week * cell
		if at < free || at+len(name) > weeks*cell-1 {
			continue
		}
		copy(line[at:], name)
		free = at + len(name) + 1
	}
	return strings.TrimRight(string(line), " ")
}

// Legend explains the shades.
func (s Style) Legend() string {
	parts := make([]string, 0, activity.Levels+1)
	for level := range activity.Levels + 1 {
		parts = append(parts, s.day(level, false))
	}
	return s.Quiet.Render(i18n.T("less")) + " " + strings.Join(parts, " ") + " " + s.Quiet.Render(i18n.T("more"))
}

// MetricName is how a metric is called.
func MetricName(metric activity.Metric) string {
	switch metric {
	case activity.MetricCost:
		return i18n.T("cost")
	case activity.MetricRequests:
		return i18n.T("requests")
	default:
		return i18n.T("tokens")
	}
}

// Day tells what was used on one day.
func (s Style) Day(r activity.Report, day time.Time) string {
	t, ok := days(r)[day.Format(time.DateOnly)]
	if !ok {
		return s.Strong.Render(DayName(day)) + "  " + s.Quiet.Render(i18n.T("no activity"))
	}
	return s.Strong.Render(DayName(day)) + "  " + s.Text.Render(used(t))
}

// used lists the tokens, the cost and the requests.
func used(t activity.Totals) string {
	text := fmt.Sprintf(i18n.T("%s tokens, %s, requests: %d"), activity.Short(t.Tokens), activity.Money(t.Cost), t.Requests)
	if t.CacheRead > 0 {
		text += fmt.Sprintf(i18n.T(" (and %s from the cache)"), activity.Short(t.CacheRead))
	}
	return text
}

// Summary tells the totals of the period in as many lines as width needs.
func (s Style) Summary(r activity.Report, width int) string {
	facts := [][2]string{
		{i18n.T("Tokens"), activity.Short(r.Total.Tokens)},
		{i18n.T("Spent"), activity.Money(r.Total.Cost)},
		{i18n.T("Active days"), fmt.Sprint(len(r.Days))},
		{i18n.T("In a row"), fmt.Sprint(r.Streak)},
		{i18n.T("Record"), fmt.Sprint(r.LongestStreak)},
	}
	if r.Saved >= 0.01 {
		facts = append(facts, [2]string{i18n.T("Saved"), "≈" + activity.Money(r.Saved)})
	}
	return s.facts(facts, width)
}

// facts writes names and values in as many lines as width needs.
func (s Style) facts(facts [][2]string, width int) string {
	var lines []string
	line := ""
	for _, fact := range facts {
		part := s.Quiet.Render(fact[0]) + " " + s.Strong.Render(fact[1])
		if line != "" && lipgloss.Width(line)+3+lipgloss.Width(part) > width {
			lines = append(lines, line)
			line = ""
		}
		if line != "" {
			line += "   "
		}
		line += part
	}
	return strings.Join(append(lines, line), "\n")
}

// Period names the time a report covers: the year, or zero for the one that
// ends today.
func Period(year int) string {
	if year == 0 {
		return i18n.T("Last year")
	}
	return fmt.Sprint(year)
}

// Ever tells what was used since the first day, whatever the period.
func (s Style) Ever(r activity.Report, width int) string {
	first, err := time.Parse(time.DateOnly, r.Ever.First)
	if err != nil {
		return ""
	}
	since := fmt.Sprintf(i18n.T("Since %s"), fmt.Sprintf("%d %s %d", first.Day(), strings.TrimSpace(i18n.T(monthsOf[first.Month()-1])), first.Year()))
	return s.facts([][2]string{
		{since + ":", activity.Short(r.Ever.Total.Tokens)},
		{i18n.T("Spent"), activity.Money(r.Ever.Total.Cost)},
		{i18n.T("Active days"), fmt.Sprint(r.Ever.Days)},
		{i18n.T("Record"), fmt.Sprint(r.Ever.LongestStreak)},
	}, width)
}

// Row is one line of a ranking.
type Row struct {
	Name string
	activity.Totals
}

// Ranking draws the busiest rows with a bar each.
func (s Style) Ranking(title string, rows []Row, metric activity.Metric, width, limit int) string {
	if len(rows) == 0 || limit <= 0 {
		return ""
	}
	top, nameWidth := 0.0, lipgloss.Width(title)
	for _, row := range rows {
		top = max(top, metric.Value(row.Totals))
	}
	rows = rows[:min(limit, len(rows))]
	const numbers = 20
	for _, row := range rows {
		nameWidth = max(nameWidth, lipgloss.Width(row.Name))
	}
	nameWidth = min(nameWidth, max(12, width/3))
	barWidth := max(0, min(40, width-nameWidth-numbers-2))

	lines := []string{s.Strong.Render(ansi.Truncate(title, width, "…"))}
	for _, row := range rows {
		share := 0.0
		if top > 0 {
			share = metric.Value(row.Totals) / top
		}
		filled := 0
		if share > 0 {
			filled = max(1, int(share*float64(barWidth)+0.5))
		}
		filled = min(filled, barWidth)
		lines = append(lines, ansi.Truncate(
			s.Text.Render(pad(ansi.Truncate(row.Name, nameWidth, "…"), nameWidth))+" "+
				s.Levels[activity.Levels].Render(strings.Repeat("━", filled))+
				s.Levels[0].Render(strings.Repeat("─", barWidth-filled))+" "+
				s.Quiet.Render(fmt.Sprintf("%7s %9s", activity.Short(row.Tokens), activity.Money(row.Cost))),
			width, ""))
	}
	return strings.Join(lines, "\n")
}

func pad(text string, width int) string {
	return text + strings.Repeat(" ", max(0, width-lipgloss.Width(text)))
}
