package i18n

import (
	"maps"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

// The texts are format strings too, so a translation has to take the same
// values in the same order, and keep the spaces that join it to its neighbors.
func TestTranslationsFitTheirPlaces(t *testing.T) {
	verbs := regexp.MustCompile(`%[-+# 0]*\d*(?:\.\d+)?[a-zA-Z%]`)
	edges := regexp.MustCompile(`^\s*|\s*$`)
	russian := regexp.MustCompile(`[ыэёъЫЭЁЪ]`)
	all := maps.Clone(uk)
	maps.Copy(all, ukErrors)
	for en, uk := range all {
		require.Equal(t, verbs.FindAllString(en, -1), verbs.FindAllString(uk, -1), en)
		if !strings.HasPrefix(uk, ",") && !strings.HasPrefix(uk, ".") {
			require.Equal(t, edges.FindAllString(en, -1), edges.FindAllString(uk, -1), en)
		}
		require.NotRegexp(t, russian, uk)
		require.NotContains(t, uk, "'", "the apostrophe is ’")
	}
}

func TestLanguage(t *testing.T) {
	t.Cleanup(func() { Use("en") })

	require.Equal(t, "Quit", T("Quit"))
	Use("uk")
	require.True(t, Ukrainian())
	require.Equal(t, "Not in the dictionary", T("Not in the dictionary"))
	require.Equal(t, "curl — небезпечна команда", Say("curl is a dangerous command"))
	require.Equal(t, "Тиждень: використано 40% · оновиться через 2 дн 3 год", Say("Тиждень: 40% used · resets in 2d 3h"))
	t.Setenv("LC_ALL", "uk_UA.UTF-8")
	Use("en")
	require.False(t, Ukrainian())
	Use("auto")
	require.True(t, Ukrainian())
}

func TestSayFindsErrorsByTheirFormat(t *testing.T) {
	Use("uk")
	t.Cleanup(func() { Use("en") })

	for en, uk := range map[string]string{
		"no sessions found":               "чатів ще немає",
		"unknown flag: --wat":             "невідома опція: --wat",
		`unknown command "x" for "kremo"`: `невідома команда "x" для "kremo"`,
		`invalid argument "a" for "-t, --tail" flag: strconv.ParseInt: parsing "a": invalid syntax`: `значення "a" не підходить для опції "-t, --tail": "a" не є числом`,
		"failed to connect to database: disk full":                                                  "не вдалося відкрити базу даних: disk full",
		"failed to unlock the server: wrong passcode":                                               "не вдалося розблокувати сервер: неправильний код",
		`session ID "ab" is ambiguous (3 matches)`:                                                  `ID "ab" підходить кільком чатам (3). Напишіть більше символів`,
		"something nobody has translated":                                                           "something nobody has translated",
	} {
		require.Equal(t, uk, Say(en))
	}
}
