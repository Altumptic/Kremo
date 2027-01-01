package config

import (
	"cmp"
	"fmt"
	"maps"
	"slices"
	"strings"

	"charm.land/catwalk/v3/pkg/catwalk"
)

// StrataLevel is how much model, context and tooling a chat's turn gets. The
// zero value turns the levels off: a turn then runs on the chat's model with
// every tool and its own effort setting.
type StrataLevel string

const (
	StrataOff    StrataLevel = ""
	StrataBase   StrataLevel = "base"
	StrataRidge  StrataLevel = "ridge"
	StrataPeak   StrataLevel = "peak"
	StrataSummit StrataLevel = "summit"
)

// StrataOffName is how "off" is written where an empty value would read as
// "not said", such as a flag or a request.
const StrataOffName = "off"

// StrataLevels are the levels from the lightest to the heaviest.
var StrataLevels = []StrataLevel{StrataBase, StrataRidge, StrataPeak, StrataSummit}

// ParseStrataLevel reads a level as people write it: its name, its number or
// its full title. "off" is the zero level.
func ParseStrataLevel(s string) (StrataLevel, bool) {
	s = strings.ToLower(strings.TrimSpace(s))
	s = strings.TrimSpace(strings.TrimPrefix(s, "strata"))
	s = strings.TrimLeft(s, "- 0")
	if s == "" || s == StrataOffName {
		return StrataOff, true
	}
	for i, level := range StrataLevels {
		number := string(rune('1' + i))
		if s == string(level) || s == number || s == number+" "+string(level) {
			return level, true
		}
	}
	return StrataOff, false
}

// String is the level's name as ParseStrataLevel reads it.
func (l StrataLevel) String() string { return cmp.Or(string(l), StrataOffName) }

// StrataLimits bound a turn. Zero means no bound.
type StrataLimits struct {
	// ContextTokens is the size Kremo keeps a request to: the system prompt,
	// the tools, the history and the message together.
	ContextTokens int64 `json:"context_tokens"`
	// OutputTokens caps one reply, thinking included.
	OutputTokens int64 `json:"output_tokens"`
}

// Title is the level's full name: STRATA-02 RIDGE.
func (l StrataLevel) Title() string {
	i := slices.Index(StrataLevels, l)
	if i < 0 {
		return ""
	}
	return fmt.Sprintf("STRATA-%02d %s", i+1, strings.ToUpper(string(l)))
}

// Limits returns what the level allows a turn.
func (l StrataLevel) Limits() StrataLimits {
	switch l {
	case StrataBase:
		return StrataLimits{ContextTokens: 4_000, OutputTokens: 4_000}
	case StrataRidge:
		return StrataLimits{ContextTokens: 12_000, OutputTokens: 12_000}
	case StrataPeak:
		return StrataLimits{ContextTokens: 32_000, OutputTokens: 32_000}
	}
	return StrataLimits{}
}

// ModelSlot is where a model picked for the level alone is kept.
func (l StrataLevel) ModelSlot() SelectedModelType { return SelectedModelType(l) }

// StrataLevelOf returns the level whose model a slot holds.
func StrataLevelOf(slot SelectedModelType) (StrataLevel, bool) {
	level := StrataLevel(slot)
	return level, slices.Contains(StrataLevels, level)
}

// effortRank orders the effort names providers use.
var effortRank = map[string]int{
	"none": 0, "off": 0, "minimal": 1, "low": 2, "medium": 3, "high": 4, "xhigh": 5, "max": 6, "ultra": 7,
}

// Effort returns the reasoning effort the level asks of a model, and whether
// a model without effort levels should think. Effort is empty when the model
// has no levels. Every model is covered: one that lacks the level meant gets
// the nearest it has.
func (l StrataLevel) Effort(model catwalk.Model) (effort string, think bool) {
	if l == StrataOff || !model.CanReason() {
		return "", false
	}
	think = l == StrataPeak || l == StrataSummit
	levels := slices.Clone(model.ReasoningEffortLevels())
	if len(levels) == 0 {
		return "", think
	}
	known := !slices.ContainsFunc(levels, func(name string) bool {
		_, ok := effortRank[strings.ToLower(name)]
		return !ok
	})
	if !known {
		// Names nobody knows are taken in the order the catalog lists them,
		// which is from the least to the most.
		last := len(levels) - 1
		at := map[StrataLevel]int{StrataBase: 0, StrataRidge: last / 2, StrataPeak: (last*2 + 2) / 3, StrataSummit: last}[l]
		return levels[at], think
	}
	rank := func(name string) int { return effortRank[strings.ToLower(name)] }
	slices.SortStableFunc(levels, func(a, b string) int { return rank(a) - rank(b) })
	switch l {
	case StrataBase:
		return levels[0], think
	case StrataSummit:
		return levels[len(levels)-1], think
	}
	want := effortRank["medium"]
	if l == StrataPeak {
		want = effortRank["high"]
	}
	best := levels[0]
	for _, name := range levels {
		// On a tie the higher one wins: the level is a promise of quality.
		if abs(rank(name)-want) <= abs(rank(best)-want) {
			best = name
		}
	}
	return best, think
}

func abs(n int) int { return max(n, -n) }

// budgetProviders take a thinking budget from a model without effort levels.
// Others that speak the same protocol get the default one, which all accept.
var budgetProviders = []string{
	string(catwalk.InferenceProviderAnthropic),
	string(catwalk.InferenceProviderBedrock),
	string(catwalk.InferenceProviderBedrockEurope),
}

// anthropicThinkingBudget is how long a model that takes a budget instead of
// an effort level may think.
func (l StrataLevel) anthropicThinkingBudget() int64 {
	switch l {
	case StrataPeak:
		return 8_000
	case StrataSummit:
		return 32_000
	}
	return 0
}

// StrataRequest is what a caller asks for one message, over the settings.
type StrataRequest struct {
	// Set is true when Level was asked for; the configured one runs
	// otherwise.
	Set   bool        `json:"set,omitempty"`
	Level StrataLevel `json:"level,omitempty"`
	// KeepModel and KeepEffort leave the chat's model and its effort alone,
	// because the caller picked them by hand.
	KeepModel  bool `json:"keep_model,omitempty"`
	KeepEffort bool `json:"keep_effort,omitempty"`
}

// StrataLevelInfo is a level as it would run now.
type StrataLevelInfo struct {
	Level  StrataLevel  `json:"level"`
	Limits StrataLimits `json:"limits"`
	// Model is what the level runs on, with its effort.
	Model SelectedModel `json:"model"`
	// Chosen is set when the model was picked for this level.
	Chosen bool `json:"chosen"`
	// Unavailable is set when the model picked for the level can't be used
	// now, so Model is the one that stands in for it.
	Unavailable bool `json:"unavailable,omitempty"`
}

// Strata is the current level and what every level would run on.
type Strata struct {
	Level  StrataLevel       `json:"level"`
	Levels []StrataLevelInfo `json:"levels"`
}

// StrataLevel returns the configured level. One that does not exist is off.
func (c *Config) StrataLevel() StrataLevel {
	if c.Options == nil {
		return StrataOff
	}
	level, _ := ParseStrataLevel(string(c.Options.Strata))
	return level
}

// Strata describes the levels for a chat on the given model.
func (c *Config) Strata(chat SelectedModel) Strata {
	s := Strata{Level: c.StrataLevel(), Levels: make([]StrataLevelInfo, 0, len(StrataLevels))}
	for _, level := range StrataLevels {
		s.Levels = append(s.Levels, c.StrataLevelInfo(level, chat))
	}
	return s
}

// StrataLevelInfo works out what a level runs on in a chat on the given
// model: the model picked for the level, else for the lightest level the
// small model, else the chat's own.
func (c *Config) StrataLevelInfo(level StrataLevel, chat SelectedModel) StrataLevelInfo {
	info := StrataLevelInfo{Level: level, Limits: level.Limits()}
	own, picked := c.Models[level.ModelSlot()]
	picked = picked && own.Model != ""
	switch {
	case picked && c.usable(own):
		info.Model, info.Chosen = own, true
	case level == StrataBase && c.usable(c.Models[SelectedModelTypeSmall]):
		info.Model = c.Models[SelectedModelTypeSmall]
	default:
		info.Model = chat
	}
	info.Unavailable = picked && !info.Chosen
	info.Model = c.ApplyStrata(level, info.Model)
	return info
}

// ApplyStrata sets how hard a selected model thinks at a level.
func (c *Config) ApplyStrata(level StrataLevel, sel SelectedModel) SelectedModel {
	if level == StrataOff || c.Providers == nil {
		return sel
	}
	model := c.GetModel(sel.Provider, sel.Model)
	if model == nil || !model.CanReason() {
		return sel
	}
	effort, think := level.Effort(*model)
	if effort != "" {
		sel.ReasoningEffort = effort
		return sel
	}
	sel.Think = think
	budget := level.anthropicThinkingBudget()
	if !think || budget == 0 || !slices.Contains(budgetProviders, sel.Provider) {
		return sel
	}
	if _, set := sel.ProviderOptions["thinking"]; set {
		return sel
	}
	// A reply must have room left after the thinking.
	if room := cmp.Or(sel.MaxTokens, model.DefaultMaxTokens); room > 0 {
		budget = min(budget, room/2)
	}
	if budget < 1024 {
		return sel
	}
	sel.ProviderOptions = maps.Clone(sel.ProviderOptions)
	if sel.ProviderOptions == nil {
		sel.ProviderOptions = make(map[string]any, 1)
	}
	sel.ProviderOptions["thinking"] = map[string]any{"budget_tokens": budget}
	return sel
}

// usable reports whether a selected model can answer now.
func (c *Config) usable(sel SelectedModel) bool {
	if sel.Model == "" || c.Providers == nil || !c.IsModelAvailable(sel.Provider, sel.Model) {
		return false
	}
	provider, _ := c.Providers.Get(sel.Provider)
	return !provider.NeedsSignIn() && c.GetModel(sel.Provider, sel.Model) != nil
}
