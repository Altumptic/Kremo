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

	"github.com/Altumptic/Kremo/internal/db"
)

// Kind says what a request was made for.
type Kind string

const (
	// KindChat is the chat's own model answering.
	KindChat Kind = "chat"
	// KindHelper is a subagent of a chat.
	KindHelper Kind = "helper"
	// KindService is Kremo's own work, such as titles and summaries.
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
	// Unread are projects whose data could not be read.
	Unread []string `json:"unread,omitempty"`
}

const dateLayout = time.DateOnly

// DefaultDays is a year and the rest of its first week.
const DefaultDays = 371

// MaxDays bounds how far back a report looks.
const MaxDays = 3660

// builder adds rows of one or more projects up to a report.
type builder struct {
	from, today time.Time
	days        map[string]Totals
	models      map[[2]string]Totals
	projects    []Project
	total       Totals
	saved       float64
	unread      []string
}

func newBuilder(now time.Time, days int) *builder {
	if days <= 0 {
		days = DefaultDays
	}
	days = min(days, MaxDays)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	return &builder{
		from:   today.AddDate(0, 0, 1-days),
		today:  today,
		days:   map[string]Totals{},
		models: map[[2]string]Totals{},
	}
}

func (b *builder) add(path string, rows []db.UsageSinceRow) {
	project := Project{Path: path}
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
		To:       b.today.Format(dateLayout),
		Days:     make([]Day, 0, len(b.days)),
		Models:   make([]Part, 0, len(b.models)),
		Projects: append([]Project{}, b.projects...),
		Total:    b.total,
		Saved:    max(0, b.saved),
		Unread:   b.unread,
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

	run := 0
	for day := b.from; !day.After(b.today); day = day.AddDate(0, 0, 1) {
		if _, ok := b.days[day.Format(dateLayout)]; ok {
			run++
			r.LongestStreak = max(r.LongestStreak, run)
		} else if !day.Equal(b.today) {
			run = 0
		}
	}
	r.Streak = run
	return r
}
