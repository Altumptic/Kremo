// Package logo renders an Iskro wordmark in a stylized way.
package logo

import (
	"fmt"
	"image/color"
	"math/rand/v2"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Iskro/internal/ui/styles"
	"github.com/charmbracelet/x/ansi"
)

// letterform represents a letterform. It can be stretched horizontally by
// a given amount via the boolean argument.
type letterform func(bool) string

const diag = `◆`

// vyshyvankaLine builds a repeating Ukrainian geometric stitch row truncated to width.
func vyshyvankaLine(row, width int) string {
	if width <= 0 {
		return ""
	}
	pattern := "▪◆▪◇"
	if row%2 == 1 {
		pattern = "◇▪◆▪"
	}
	var b strings.Builder
	for ansi.StringWidth(b.String()) < width {
		b.WriteString(pattern)
	}
	return ansi.Truncate(b.String(), width, "")
}

// Opts are the options for rendering the Iskro title art.
type Opts struct {
	FieldColor   color.Color // diagonal lines
	TitleColorA  color.Color // left gradient ramp point
	TitleColorB  color.Color // right gradient ramp point
	CharmColor   color.Color // Charm™ text color
	VersionColor color.Color // version text color
	Width        int         // width of the rendered logo, used for truncation
	Hyper        bool        // whether it is Iskro or Hyperiskro

	// When true, stretch a random letterform on each render. Has no effect in
	// compact mode. Mainly for testing. In production you will want to cache
	// the stretched letterform to keep the logo from jittering on resize.
	Unstable bool
}

// Render renders the Iskro logo. Set the argument to true to render the narrow
// version, intended for use in a sidebar.
//
// The compact argument determines whether it renders compact for the sidebar
// or wider for the main pane.
func Render(base lipgloss.Style, version string, compact bool, o Opts) string {
	charm := "Altumptic"

	fg := func(c color.Color, s string) string {
		return lipgloss.NewStyle().Foreground(c).Render(s)
	}

	// Title.
	const spacing = 1
	iskroLetterforms := []letterform{
		LetterI,
		LetterS,
		LetterK,
		LetterR,
		LetterO,
	}

	stretchIndex := -1 // -1 means no stretching.
	if !compact && !o.Unstable {
		stretchIndex = cachedRandN(len(iskroLetterforms))
	} else if !compact && o.Unstable {
		stretchIndex = rand.IntN(len(iskroLetterforms))
	}
	iskro := renderWord(spacing, stretchIndex, iskroLetterforms...)
	iskroWidth := lipgloss.Width(iskro)
	b := new(strings.Builder)
	for r := range strings.SplitSeq(iskro, "\n") {
		fmt.Fprintln(b, styles.ApplyForegroundGrad(base, r, o.TitleColorA, o.TitleColorB))
	}
	iskro = b.String()

	// Altumptic signature and version.
	metaRowGap := 1
	maxVersionWidth := max(0, iskroWidth-lipgloss.Width(charm)-metaRowGap)
	version = ansi.Truncate(version, maxVersionWidth, "…")
	gap := max(0, iskroWidth-lipgloss.Width(charm)-lipgloss.Width(version))
	metaRow := fg(o.CharmColor, charm) + strings.Repeat(" ", gap) + fg(o.VersionColor, version)

	// Join the meta row and big ISKRO title.
	iskro = strings.TrimSpace(metaRow + "\n" + iskro)

	// Narrow version with subtle vyshyvanka border.
	if compact {
		top := fg(o.FieldColor, vyshyvankaLine(0, iskroWidth))
		bottom := fg(o.FieldColor, vyshyvankaLine(1, iskroWidth))
		return strings.Join([]string{top, iskro, bottom, ""}, "\n")
	}

	fieldHeight := lipgloss.Height(iskro)

	// Left vyshyvanka field.
	const leftWidth = 6
	leftField := new(strings.Builder)
	for i := range fieldHeight {
		fmt.Fprintln(leftField, fg(o.FieldColor, vyshyvankaLine(i, leftWidth)))
	}

	// Right vyshyvanka field.
	rightWidth := max(15, o.Width-iskroWidth-leftWidth-2) // 2 for the gap.
	rightField := new(strings.Builder)
	for i := range fieldHeight {
		width := max(4, rightWidth-i)
		fmt.Fprint(rightField, fg(o.FieldColor, vyshyvankaLine(i+1, width)), "\n")
	}

	// Return the wide version.
	const hGap = " "
	logo := lipgloss.JoinHorizontal(lipgloss.Top, leftField.String(), hGap, iskro, hGap, rightField.String())
	if o.Width > 0 {
		// Truncate the logo to the specified width.
		lines := strings.Split(logo, "\n")
		for i, line := range lines {
			lines[i] = ansi.Truncate(line, o.Width, "")
		}
		logo = strings.Join(lines, "\n")
	}
	return logo
}

// SmallRender renders a smaller version of the Iskro logo, suitable for
// smaller windows or sidebar usage.
func SmallRender(t *styles.Styles, width int, o Opts) string {
	name := "ISKRO"
	charm := "Altumptic"
	title := t.Logo.SmallCharm.Render(charm)
	title = fmt.Sprintf("%s %s", title, styles.ApplyBoldForegroundGrad(t.Logo.GradCanvas, name, t.Logo.SmallGradFromColor, t.Logo.SmallGradToColor))
	remainingWidth := width - lipgloss.Width(title) - 1 // 1 for the space after the name
	if remainingWidth > 0 {
		lines := strings.Repeat("╱", remainingWidth)
		title = fmt.Sprintf("%s %s", title, t.Logo.SmallDiagonals.Render(lines))
	}
	return title
}
