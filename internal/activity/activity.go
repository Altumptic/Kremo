// Package activity keeps what every request to a model used, and adds it up
// by day, model and project.
package activity

import (
	"cmp"
	"context"
	"database/sql"
	"slices"
	"strings"
	"time"

	"github.com/Altumptic/Iskro/internal/db"
)

// Kind says what a request was made for.
type Kind string

const (
	// KindChat is the chat's own model answering.
	KindChat Kind = "chat"
	// KindHelper is a subagent of a chat.
	KindHelper Kind = "helper"
	// KindService is Iskro's own work, such as titles and summaries.
	KindService Kind = "service"
)

// Usage is what one request used.
type Usage struct {
	// SessionID is the chat, also for a request of its subagent.
	SessionID       string
	Kind            Kind
	Provider, Model string
	// Input leaves out the tokens read from and written to the cache.
	Input, Output, CacheRead, CacheWrite int64
	Cost                                 float64
	// ChatCost is what the same request costs on the chat's own model.
	ChatCost float64
}

// Totals adds up requests.
type Totals struct {
	Requests int64 `json:"requests"`
	// Tokens are the ones processed anew: input, output, and what was put
	// in the cache. Reading the cache repeats the same text on every step,
	// so it is counted apart.
	Tokens    int64   `json:"tokens"`
	Input     int64   `json:"input"`
	Output    int64   `json:"output"`
	CacheRead int64   `json:"cache_read"`
	Cost      float64 `json:"cost"`
}

func (t *Totals) add(o Totals) {
	t.Requests += o.Requests
	t.Tokens += o.Tokens
	t.Input += o.Input
	t.Output += o.Output
	t.CacheRead += o.CacheRead
	t.Cost += o.Cost
}

// Part is what one model did in one role.
type Part struct {
	Kind     Kind   `json:"kind,omitempty"`
	Provider string `json:"provider"`
	Model    string `json:"model"`
	Totals
}

// Chat is what one chat used.
type Chat struct {
	Total Totals `json:"total"`
	Parts []Part `json:"parts"`
	// Saved estimates how much more the subagents' requests would have cost
	// on the chat's own model. It is never negative.
	Saved float64 `json:"saved"`
}

// Service keeps the usage of one data directory.
type Service struct {
	conn *sql.DB
	q    *db.Queries
}

// NewService returns the service of an open database.
func NewService(conn *sql.DB) *Service {
	return &Service{conn: conn, q: db.New(conn)}
}

// Record keeps what a request used.
func (s *Service) Record(ctx context.Context, u Usage) error {
	return s.q.CreateUsage(ctx, db.CreateUsageParams{
		CreatedAt:        time.Now().Unix(),
		SessionID:        u.SessionID,
		Kind:             string(u.Kind),
		Provider:         u.Provider,
		Model:            u.Model,
		InputTokens:      u.Input,
		OutputTokens:     u.Output,
		CacheReadTokens:  u.CacheRead,
		CacheWriteTokens: u.CacheWrite,
		Cost:             u.Cost,
		ChatCost:         u.ChatCost,
	})
}

// Chat adds up what a chat and its subagents used.
func (s *Service) Chat(ctx context.Context, sessionID string) (Chat, error) {
	rows, err := s.q.UsageOfSession(ctx, sessionID)
	if err != nil {
		return Chat{}, err
	}
	chat := Chat{Parts: []Part{}}
	for _, row := range rows {
		part := Part{Kind: Kind(row.Kind), Provider: row.Provider, Model: row.Model, Totals: Totals{
			Requests:  row.Requests,
			Tokens:    row.InputTokens + row.OutputTokens + row.CacheWriteTokens,
			Input:     row.InputTokens + row.CacheWriteTokens,
			Output:    row.OutputTokens,
			CacheRead: row.CacheReadTokens,
			Cost:      row.Cost,
		}}
		chat.Parts = append(chat.Parts, part)
		chat.Total.add(part.Totals)
		if part.Kind == KindHelper {
			chat.Saved += row.ChatCost - row.Cost
		}
	}
	chat.Saved = max(0, chat.Saved)
	return chat, nil
}

// Day is what was used on one day, in the time zone of this computer.
type Day struct {
	// Date is like 2027-01-31.
	Date string `json:"date"`
	Totals
}

// Project is what was used in one project.
type Project struct {
	Path string `json:"path"`
	Totals
}

// Report is the activity of a period.
type Report struct {
	// From and To are the first and the last day, both included.
	From string `json:"from"`
	To   string `json:"to"`
	// Days are the days with any activity, oldest first.
	Days  []Day  `json:"days"`
	Total Totals `json:"total"`
	// Models and Projects start with the busiest.
	Models   []Part    `json:"models"`
	Projects []Project `json:"projects"`
	// Streak is the number of days in a row up to today, or up to yesterday
	// while today is still empty.
	Streak        int     `json:"streak"`
	LongestStreak int     `json:"longest_streak"`
	Saved         float64 `json:"saved"`
	// Ever covers all the time there are records of, whatever the period.
	Ever Ever `json:"ever"`
	// Unread are projects whose data could not be read.
	Unread []string `json:"unread,omitempty"`
}

// Ever is the activity from the first day on.
type Ever struct {
	// First is the first day with any activity. Empty means there is none.
	First string `json:"first,omitempty"`
	// Days counts the days with any activity.
	Days          int    `json:"days"`
	LongestStreak int    `json:"longest_streak"`
	Total         Totals `json:"total"`
}

const dateLayout = time.DateOnly

// DefaultDays is a year and the rest of its first week.
const DefaultDays = 371

// MaxDays bounds how long a period a report covers.
const MaxDays = 3660

// builder adds rows of one or more projects up to a report.
// Year returns the period that covers a calendar year, up to today when it is
// not over yet.
func Year(year int, now time.Time) (days int, until time.Time) {
	if year >= now.Year() {
		return now.YearDay(), time.Time{}
	}
	until = time.Date(year, time.December, 31, 0, 0, 0, 0, now.Location())
	return until.YearDay(), until
}

// Earlier returns the calendar year to show before the one shown, where zero
// stands for the year that ends today. It is zero when nothing is older.
func (r Report) Earlier(year int, now time.Time) int {
	if r.Ever.First == "" || r.Ever.First >= r.From {
		return 0
	}
	if year == 0 {
		return now.Year() - 1
	}
	return year - 1
}

// Later returns the calendar year to show after the one shown, see
// [Report.Earlier].
func Later(year int, now time.Time) int {
	if year == 0 || year+1 >= now.Year() {
		return 0
	}
	return year + 1
}

type builder struct {
	// from and to are the first and the last day of the period.
	from, to time.Time
	today    time.Time
	days     map[string]Totals
	models   map[[2]string]Totals
	projects []Project
	total    Totals
	saved    float64
	unread   []string
	// active holds every day with activity, also outside of the period.
	active map[string]bool
	ever   Totals
}

// newBuilder starts a report of some days that end with until, or with today
// when it is zero or still to come.
func newBuilder(now time.Time, days int, until time.Time) *builder {
	if days <= 0 {
		days = DefaultDays
	}
	days = min(days, MaxDays)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	to := today
	if !until.IsZero() {
		if day := time.Date(until.Year(), until.Month(), until.Day(), 0, 0, 0, 0, now.Location()); day.Before(today) {
			to = day
		}
	}
	return &builder{
		from:   to.AddDate(0, 0, 1-days),
		to:     to,
		today:  today,
		active: map[string]bool{},
		days:   map[string]Totals{},
		models: map[[2]string]Totals{},
	}
}

func (b *builder) add(path string, rows []db.UsageSinceRow) {
	project := Project{Path: path}
	from, to := b.from.Format(dateLayout), b.to.Format(dateLayout)
	for _, row := range rows {
		t := Totals{
			Requests:  row.Requests,
			Tokens:    row.InputTokens + row.OutputTokens + row.CacheWriteTokens,
			Input:     row.InputTokens + row.CacheWriteTokens,
			Output:    row.OutputTokens,
			CacheRead: row.CacheReadTokens,
			Cost:      row.Cost,
		}
		date := time.Unix(row.Slot, 0).In(b.today.Location()).Format(dateLayout)
		b.active[date] = true
		b.ever.add(t)
		if date < from || date > to {
			continue
		}
		day := b.days[date]
		day.add(t)
		b.days[date] = day
		key := [2]string{row.Provider, row.Model}
		model := b.models[key]
		model.add(t)
		b.models[key] = model
		project.add(t)
		b.total.add(t)
		if Kind(row.Kind) == KindHelper {
			b.saved += row.ChatCost - row.Cost
		}
	}
	if project.Requests > 0 {
		b.projects = append(b.projects, project)
	}
}

// busier sorts by tokens, then cost, then requests, the most first.
func busier(a, b Totals) int {
	return cmp.Or(cmp.Compare(b.Tokens, a.Tokens), cmp.Compare(b.Cost, a.Cost), cmp.Compare(b.Requests, a.Requests))
}

func (b *builder) report() Report {
	r := Report{
		From:     b.from.Format(dateLayout),
		To:       b.to.Format(dateLayout),
		Days:     make([]Day, 0, len(b.days)),
		Models:   make([]Part, 0, len(b.models)),
		Projects: append([]Project{}, b.projects...),
		Total:    b.total,
		Saved:    max(0, b.saved),
		Unread:   b.unread,
		Ever:     Ever{Days: len(b.active), Total: b.ever},
	}
	for date, t := range b.days {
		r.Days = append(r.Days, Day{Date: date, Totals: t})
	}
	slices.SortFunc(r.Days, func(a, b Day) int { return strings.Compare(a.Date, b.Date) })
	for key, t := range b.models {
		r.Models = append(r.Models, Part{Provider: key[0], Model: key[1], Totals: t})
	}
	slices.SortFunc(r.Models, func(a, b Part) int {
		return cmp.Or(busier(a.Totals, b.Totals), strings.Compare(a.Provider, b.Provider), strings.Compare(a.Model, b.Model))
	})
	slices.SortFunc(r.Projects, func(a, b Project) int {
		return cmp.Or(busier(a.Totals, b.Totals), strings.Compare(a.Path, b.Path))
	})

	r.Streak, r.LongestStreak = b.streaks(b.from, b.to)
	for date := range b.active {
		if r.Ever.First == "" || date < r.Ever.First {
			r.Ever.First = date
		}
	}
	if first, err := time.ParseInLocation(dateLayout, r.Ever.First, b.today.Location()); err == nil {
		_, r.Ever.LongestStreak = b.streaks(first, b.today)
	}
	return r
}

// streaks returns how many days in a row were active at the end of a period,
// and the most there were within it.
func (b *builder) streaks(from, to time.Time) (last, longest int) {
	for day := from; !day.After(to); day = day.AddDate(0, 0, 1) {
		if b.active[day.Format(dateLayout)] {
			last++
			longest = max(longest, last)
		} else if !day.Equal(b.today) {
			last = 0
		}
	}
	return last, longest
}
