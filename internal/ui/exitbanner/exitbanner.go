// Package exitbanner renders what Kremo prints after the TUI exits.
package exitbanner

import (
	"math/rand/v2"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/session"
	"github.com/Altumptic/Kremo/internal/stringext"
	"github.com/Altumptic/Kremo/internal/ui/logo"
	"github.com/Altumptic/Kremo/internal/ui/styles"
	"github.com/Altumptic/Kremo/internal/version"
	"github.com/charmbracelet/x/ansi"
)

// FallbackWidth is used when stdout is not a terminal, so the banner still
// wraps to something sane when output is piped or captured.
const FallbackWidth = 80

// Render returns the exit banner using the active theme, or an empty string when
// there is nothing to print. A nil or untitled session means the resume hint is
// omitted, which for the compact banner leaves nothing at all.
func Render(t *styles.Styles, banner config.ExitBanner, sess *session.Session, width int) string {
	if width <= 0 {
		width = FallbackWidth
	}
	hasSession := sess != nil && sess.ID != ""

	switch banner {
	case config.ExitBannerNone:
		return ""

	case config.ExitBannerCompact:
		if !hasSession {
			return ""
		}
		return sessionResumeLines(t, sess, width)

	default:
		// Unrecognized values render the full banner rather than nothing.
		style := lipgloss.NewStyle().Padding(1, 3)
		contentWidth := width - style.GetHorizontalFrameSize()

		sections := []string{logoSection(t, contentWidth)}
		if hasSession {
			sections = append(sections, sessionResumeLines(t, sess, contentWidth))
		}
		return style.Render(strings.Join(sections, "\n\n"))
	}
}

// logoSection returns the ASCII art logo followed by the parting message.
func logoSection(t *styles.Styles, contentWidth int) string {
	kremoLogo := logo.Render(t.Logo.GradCanvas, version.Version, true, logo.Opts{
		FieldColor:   t.Logo.FieldColor,
		TitleColorA:  t.Logo.TitleColorA,
		TitleColorB:  t.Logo.TitleColorB,
		CharmColor:   t.Logo.CharmColor,
		VersionColor: t.Logo.VersionColor,
		Hyper:        false,
	})
	// Wrap the greeting and the message together: wrapping only the message
	// leaves the greeting's own width unaccounted for and overflows the frame.
	return kremoLogo + "\n" +
		t.ExitBanner.Text.Width(contentWidth).Render(i18n.T("Kremo · Altumptic — Local Autonomous Agent"))
}

// sessionResumeLines returns the "Session  <title>\nContinue kremo -s <hash>"
// pair used by the exit banner.
func sessionResumeLines(t *styles.Styles, sess *session.Session, contentWidth int) string {
	title := stringext.Printable(strings.ReplaceAll(sess.Title, "\n", " "))

	labelWidth := lipgloss.Width(i18n.T("Session  "))
	titleWidth := contentWidth - labelWidth
	if titleWidth > 0 {
		title = ansi.Truncate(title, titleWidth, "…")
	}

	hash := session.HashID(sess.ID)[:7]
	sessionLine := t.ExitBanner.Label.Render(i18n.T("Session  ")) + t.ExitBanner.Text.Render(title)
	continueLine := t.ExitBanner.Label.Render(i18n.T("Continue ")) + t.ExitBanner.Text.Render("kremo -s "+hash)
	return sessionLine + "\n" + continueLine
}

// randomExitMessage returns a random exit message.
func randomExitMessage() string {
	messages := []string{
		"",
		i18n.T("See ya later."),
		i18n.T("You look great."),
		i18n.T("Have a gorgeous time."),
		i18n.T("Get some rest."),
		i18n.T("Come back soon."),
		i18n.T("You worked handsomely."),
		i18n.T("Time for a snack."),
		i18n.T("Who’s hungry?"),
		i18n.T("That was fun."),
		i18n.T("See you at breakfast?"),
		i18n.T("Time for a nap."),
		i18n.T("Who wants some spaghetti?"),
		i18n.T("Take care of yourself."),
		i18n.T("Remember to hydrate."),
		i18n.T("Time for a swim?"),
		i18n.T("You’re quite glamorous, you know."),
		i18n.T("Nice work."),
		i18n.T("You’re a sensation."),
		i18n.T("Where’s my eyeliner?"),
		i18n.T("It’s tea time."),
	}
	return messages[rand.IntN(len(messages))]
}
