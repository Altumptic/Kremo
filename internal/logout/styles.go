package logout

import (
	"charm.land/lipgloss/v2"

	"github.com/Altumptic/Kremo/internal/brand"
)

// buttonPadding is the horizontal padding inside a button.
const buttonPadding = 5

var (
	questionStyle = lipgloss.NewStyle().
			Bold(true)

	buttonFocusedStyle = lipgloss.NewStyle().
				Foreground(lipgloss.Color("#f4f0ea")).
				Background(brand.Red)
	buttonBlurredStyle = lipgloss.NewStyle().
				Foreground(lipgloss.Color("#c2bcb4")).
				Background(lipgloss.Color("#1f2022"))

	choiceSelectedStyle = lipgloss.NewStyle().
				Bold(true).
				Foreground(brand.Red)
)

// renderButton renders a selectable button with an underlined accelerator
// key (its first letter).
func renderButton(text string, selected bool) string {
	base := buttonBlurredStyle
	if selected {
		base = buttonFocusedStyle
	}
	rendered := base.Padding(0, buttonPadding).Render(text)
	if text != "" {
		// Underline the accelerator key (the first letter). The range style
		// must not carry padding, as StyleRanges re-renders the matched text.
		rendered = lipgloss.StyleRanges(rendered,
			lipgloss.NewRange(buttonPadding, buttonPadding+1, base.Underline(true)))
	}
	return rendered
}
