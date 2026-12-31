// Package i18n says the texts of the terminal interface in Ukrainian. The
// English text is written where it is used and doubles as the key, so a text
// nobody has translated yet shows in English instead of breaking.
package i18n

import (
	"cmp"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
)

// ukrainian says whether the interface speaks Ukrainian now. The picker of the
// language switches it while the interface runs.
var ukrainian atomic.Bool

// Use sets the language for a value of the language option: "uk", "en", or
// anything else for the language of the system.
func Use(language string) {
	switch language {
	case "uk":
		ukrainian.Store(true)
	case "en":
		ukrainian.Store(false)
	default:
		ukrainian.Store(isUkrainian(systemLanguage()))
	}
}

// Ukrainian reports whether the interface speaks Ukrainian.
func Ukrainian() bool { return ukrainian.Load() }

// T returns text in the language of the interface.
func T(text string) string {
	if ukrainian.Load() {
		if uk, ok := uk[text]; ok {
			return uk
		}
	}
	return text
}

// Has reports whether text is translated.
func Has(text string) bool {
	_, ok := uk[text]
	return ok
}

// reasons are the sentences the core builds around names.
var reasons = []struct {
	en *regexp.Regexp
	uk string
}{
	{regexp.MustCompile(`(\S+) is a dangerous command`), "$1 — небезпечна команда"},
	{regexp.MustCompile(`^(.+) are dangerous commands`), "$1 — небезпечні команди"},
	{regexp.MustCompile(`(\S+) hides the command it runs`), "$1 приховує команду, яку запускає"},
	{regexp.MustCompile(`^Your credentials for (.+) were rejected\. Update its API key in the provider settings\.$`), "$1 не приймає ваш ключ. Оновіть його в налаштуваннях провайдера."},
	{regexp.MustCompile(`^Even right after compacting, the conversation fills this model's (\d+)-token context window\..*$`), "Навіть після стиснення розмова заповнює все контекстне вікно моделі, $1 токенів. Виберіть модель із більшим вікном або скоротіть файли контексту, як-от AGENTS.md."},
	{regexp.MustCompile(`^The provider ended this response before it was complete.*$`), "Провайдер завершив відповідь завчасно. Спробуйте ще раз або виберіть іншу модель."},
	// What is left of the plan of a provider, as in "Weekly: 40% used · resets
	// in 2d 3h".
	{regexp.MustCompile(`: (\d+)% used\b`), ": використано $1%"},
	{regexp.MustCompile(`: ([\d.e+]+) left\b`), ": залишилося $1"},
	{regexp.MustCompile(` · resets now$`), " · оновлюється зараз"},
	{regexp.MustCompile(` · resets in (.+)$`), " · оновиться через $1"},
	{regexp.MustCompile(`( · оновиться через )(\d+)d\b`), "$1$2 дн"},
	{regexp.MustCompile(`( · оновиться через .*?)(\d+)h\b`), "$1$2 год"},
	{regexp.MustCompile(`( · оновиться через .*?)(\d+)m\b`), "$1$2 хв"},
	{regexp.MustCompile(`^Failed after (\d+) attempts\. `), "Невдалих спроб: $1. "},
}

// Say is [T] for a text the core put together, such as the reason a command
// counts as dangerous.
func Say(text string) string {
	if !ukrainian.Load() {
		return text
	}
	if uk, ok := uk[text]; ok {
		return uk
	}
	if uk, ok := sayError(text); ok {
		return uk
	}
	for _, r := range reasons {
		text = r.en.ReplaceAllString(text, r.uk)
	}
	return text
}

var verb = regexp.MustCompile(`%[a-zA-Z]`)

// formats finds the format an error was made with. The longest formats come
// first, because a short one can also match what a longer one says better.
var formats = sync.OnceValue(func() []errorFormat {
	var formats []errorFormat
	for en, uk := range ukErrors {
		var pattern strings.Builder
		rest := en
		for _, at := range verb.FindAllStringIndex(en, -1) {
			pattern.WriteString(regexp.QuoteMeta(en[len(en)-len(rest) : at[0]]))
			switch en[at[0]:at[1]] {
			case "%q":
				pattern.WriteString(`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`)
			case "%d":
				pattern.WriteString(`(\d+)`)
			default:
				pattern.WriteString(`(.+?)`)
			}
			rest = en[at[1]:]
		}
		pattern.WriteString(regexp.QuoteMeta(rest))
		formats = append(formats, errorFormat{regexp.MustCompile(`(?s)^` + pattern.String() + `$`), en, uk})
	}
	slices.SortFunc(formats, func(a, b errorFormat) int {
		return cmp.Or(cmp.Compare(len(b.en), len(a.en)), strings.Compare(a.en, b.en))
	})
	return formats
})

type errorFormat struct {
	pattern *regexp.Regexp
	en, uk  string
}

// sayError translates an error by its format, and the errors it wraps.
func sayError(text string) (string, bool) {
	for _, f := range formats() {
		values := f.pattern.FindStringSubmatch(text)
		if values == nil {
			continue
		}
		verbs := verb.FindAllString(f.en, -1)
		next := 0
		return verb.ReplaceAllStringFunc(f.uk, func(string) string {
			next++
			if kind := verbs[next-1]; kind == "%w" || kind == "%v" {
				return Say(values[next])
			}
			return values[next]
		}), true
	}
	return "", false
}

func isUkrainian(language string) bool {
	return strings.HasPrefix(strings.ToLower(language), "uk")
}

// environmentLanguage is the language the shell asks programs for.
func environmentLanguage() string {
	return cmp.Or(os.Getenv("LC_ALL"), os.Getenv("LC_MESSAGES"), os.Getenv("LANG"))
}
