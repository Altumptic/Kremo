package model

import (
	"image"
	"strings"
	"testing"

	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/csync"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/charmbracelet/x/ansi"
	"github.com/stretchr/testify/require"
)

// As the landing page shrinks it drops its padding first, then the
// status columns and the model info, and keeps the working directory
// longest.
func TestLandingViewShrinksInOrder(t *testing.T) {
	t.Parallel()

	u := newTestUI()
	u.state = uiLanding
	u.com.Workspace = &testWorkspace{cfg: &config.Config{
		Options:   &config.Options{},
		Providers: csync.NewMap[string, config.ProviderConfig](),
	}}
	render := func(h int) []string {
		u.layout.main = image.Rect(0, 0, 80, h)
		// Only the rows that fit the area are drawn.
		lines := strings.Split(ansi.Strip(u.landingView()), "\n")
		return lines[:min(len(lines), h)]
	}

	full := strings.Join(render(20), "\n")
	require.Contains(t, full, "LSPs")
	require.Contains(t, full, "kremo-test")

	fullHeight := landingFullHeight(lipgloss.Height(u.modelInfo(80)))
	for h := 1; h < 20; h++ {
		lines := render(h)
		out := strings.Join(lines, "\n")
		require.Containsf(t, out, "kremo-test", "h=%d: working directory dropped:\n%s", h, out)
		if h < fullHeight && strings.Contains(out, "LSPs") {
			require.NotEqualf(t, "", strings.TrimSpace(lines[0]), "h=%d: padding kept over the status columns:\n%s", h, out)
		}
	}
	require.NotContains(t, strings.Join(render(4), "\n"), "LSPs", "status columns go before the model info")
}

// A roomy landing page introduces the agent; a
// smaller one spends the space on the working directory and status.
func TestLandingViewIntroducesAgent(t *testing.T) {
	t.Parallel()

	cfg := &config.Config{
		Options:   &config.Options{},
		Providers: csync.NewMap[string, config.ProviderConfig](),
	}
	u := newTestUI()
	u.state = uiLanding
	u.com.Workspace = &testWorkspace{cfg: cfg}
	render := func(w, h int) string {
		u.layout.main = image.Rect(0, 0, w, h)
		out := ansi.Strip(u.landingView())
		require.LessOrEqual(t, lipgloss.Width(out), w, "%dx%d", w, h)
		require.LessOrEqual(t, lipgloss.Height(out), h-1, "%dx%d", w, h)
		return out
	}

	for _, size := range [][2]int{{welcomeMinWidth, welcomeMinHeight}, {120, 40}} {
		out := render(size[0], size[1])
		require.Contains(t, out, "I'm Kemchyk")
		require.Contains(t, out, "kremo-test")
		require.Contains(t, out, "LSPs")
	}
	require.NotContains(t, render(welcomeMinWidth-1, 40), "Kemchyk")
	require.NotContains(t, render(120, welcomeMinHeight-1), "Kemchyk")
}

// The whole interface follows the language, down to the keys in the help line.
// It is one setting for the program, so this test doesn't run beside others.
func TestUseLanguage(t *testing.T) {
	t.Cleanup(func() { i18n.Use("en") })

	u := newHostThemeTestUI(t, &config.Config{
		Options:   &config.Options{TUI: &config.TUIOptions{}},
		Providers: csync.NewMap[string, config.ProviderConfig](),
	})
	u.state = uiLanding
	u.layout.main = image.Rect(0, 0, 120, 40)

	u.useLanguage(config.LanguageUkrainian)
	require.Contains(t, ansi.Strip(u.landingView()), "Привіт, я Кемчик")
	require.Equal(t, "вийти", u.keyMap.Quit.Help().Desc)

	u.useLanguage(config.LanguageEnglish)
	require.Contains(t, ansi.Strip(u.landingView()), "I'm Kemchyk")
	require.Equal(t, "quit", u.keyMap.Quit.Help().Desc)
}

// The landing page gives up the blank row above its header only when
// the full layout would not fit with it, measured against the model
// info it actually shows.
func TestLandingLayoutKeepsTopRowWhenFullLayoutFits(t *testing.T) {
	t.Parallel()

	u := newTestUI()
	u.state = uiLanding
	u.com.Workspace = &testWorkspace{cfg: &config.Config{
		Options:   &config.Options{},
		Providers: csync.NewMap[string, config.ProviderConfig](),
	}}
	fullHeight := landingFullHeight(lipgloss.Height(u.modelInfo(76)))
	require.Equal(t, 1, lipgloss.Height(u.modelInfo(76)), "test expects one-row model info")

	l := u.generateLayout(80, 24)
	require.Equal(t, 1, l.header.Min.Y, "80x24: blank row above the header dropped")
	require.GreaterOrEqual(t, l.main.Dy(), fullHeight)

	for h := 10; h <= 40; h++ {
		l := u.generateLayout(80, h)
		if l.header.Min.Y == 0 {
			require.Lessf(t, l.main.Dy()-1, fullHeight, "h=%d: top row dropped though the full layout fit", h)
		} else {
			require.GreaterOrEqualf(t, l.main.Dy(), fullHeight, "h=%d: top row kept on a short terminal", h)
		}
	}
}
