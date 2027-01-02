package styles

import (
	"cmp"
	"image/color"

	"charm.land/lipgloss/v2"
)

// DefaultThemeName is the built-in theme used when none is configured.
const DefaultThemeName = "altumptic"

// altumpticPalette is the short list of colors an Altumptic theme is made of.
// Everything [quickStyle] needs is derived from it.
type altumpticPalette struct {
	// Surfaces, from the window background to the most raised one.
	bg, surface, raised, high, hover string
	// Text, from the strongest to the faintest.
	fg, subtle, muted, faint string
	// Accent marks what is interactive or active, onAccent is text on it and
	// accentHover is a button under the pointer, which onAccent must read on.
	accent, accentDim, onAccent, accentHover string
	// Status hues.
	ok, warn, bad, info string
}

// AltumpticVyshyvanka returns the default Iskro theme: obsidian, warm ivory
// and the crimson stitch of brand/preview.webp.
func AltumpticVyshyvanka() Styles {
	return quickStyle(altumpticOpts())
}

func altumpticOpts() quickStyleOpts {
	// Strictly black, white and red, plus neutral gray steps.
	return altumpticPalette{
		bg: "#0D0E0F", surface: "#141517", raised: "#1D1E20", high: "#2A2B2E", hover: "#3D3E42",
		fg: "#F4F0EA", subtle: "#BFB9B2", muted: "#8B8782", faint: "#565350",
		accent: "#C81E2B", accentDim: "#7A161E", onAccent: "#F4F0EA",
		ok: "#F4F0EA", warn: "#BFB9B2", bad: "#C81E2B", info: "#F4F0EA",
	}.opts()
}

func altumpticLightOpts() quickStyleOpts {
	return altumpticPalette{
		bg: "#F7F3ED", surface: "#EFE9E1", raised: "#E6DFD5", high: "#D5CCC0", hover: "#C3B9AB",
		fg: "#1B1817", subtle: "#423C38", muted: "#6B635D", faint: "#958C84",
		accent: "#A81521", accentDim: "#E3B9BB", onAccent: "#FFFFFF", accentHover: "#7F101A",
		ok: "#2E6B3A", warn: "#8A5A00", bad: "#A81521", info: "#24557A",
	}.opts()
}

func altumpticAmberOpts() quickStyleOpts {
	return altumpticPalette{
		bg: "#151617", surface: "#1D1E1F", raised: "#262728", high: "#333435", hover: "#45464A",
		fg: "#E8D9BC", subtle: "#C3B496", muted: "#94876F", faint: "#63594A",
		accent: "#E78A4E", accentDim: "#6B4129", onAccent: "#1A1208", accentHover: "#F2A873",
		ok: "#A9B665", warn: "#D8A657", bad: "#EA6962", info: "#7DAEA3",
	}.opts()
}

func altumpticMidnightOpts() quickStyleOpts {
	return altumpticPalette{
		bg: "#0B1020", surface: "#11172A", raised: "#192138", high: "#27314D", hover: "#38446A",
		fg: "#E3E9F7", subtle: "#B4BFDA", muted: "#7F8BAC", faint: "#515C7C",
		accent: "#7AA2F7", accentDim: "#2F4373", onAccent: "#0B1020", accentHover: "#A9C1FA",
		ok: "#8FD694", warn: "#E5C07B", bad: "#F7768E", info: "#7DCFFF",
	}.opts()
}

// The daltonized themes tell good from bad by blue against orange, which
// stays distinct with red-green color blindness.
func altumpticDaltonizedOpts() quickStyleOpts {
	return altumpticPalette{
		bg: "#0D0E0F", surface: "#141517", raised: "#1D1E20", high: "#2A2B2E", hover: "#3D3E42",
		fg: "#F4F0EA", subtle: "#C4BFB8", muted: "#8F8B86", faint: "#5A5754",
		accent: "#4C9BE8", accentDim: "#1F4569", onAccent: "#08131F", accentHover: "#7DB8F0",
		ok: "#4C9BE8", warn: "#F0C808", bad: "#F08C28", info: "#A8D4FF",
	}.opts()
}

func altumpticLightDaltonizedOpts() quickStyleOpts {
	return altumpticPalette{
		bg: "#F7F3ED", surface: "#EFE9E1", raised: "#E6DFD5", high: "#D5CCC0", hover: "#C3B9AB",
		fg: "#1B1817", subtle: "#423C38", muted: "#6B635D", faint: "#958C84",
		accent: "#0B5CAD", accentDim: "#B9D2EC", onAccent: "#FFFFFF", accentHover: "#084581",
		ok: "#0B5CAD", warn: "#7A5C00", bad: "#A14D00", info: "#155E8B",
	}.opts()
}

// altumpticVariantOverrides picks badge text by contrast, because the accents
// of the variants range from pale blue to deep crimson.
func altumpticVariantOverrides(opts func() quickStyleOpts) func(Styles) Styles {
	return func(s Styles) Styles {
		return legibleBadges(s, opts())
	}
}

func (p altumpticPalette) opts() quickStyleOpts {
	c := func(hex string) color.Color { return lipgloss.Color(hex) }
	return quickStyleOpts{
		primary:   c(p.accent),
		secondary: c(p.fg),
		accent:    c(p.accent),
		keyword:   c(p.accent),

		fgBase:       c(p.fg),
		fgSubtle:     c(p.subtle),
		fgMoreSubtle: c(p.muted),
		fgMostSubtle: c(p.faint),

		onPrimary: c(p.onAccent),

		bgBase:         c(p.bg),
		bgLeastVisible: c(p.surface),
		bgLessVisible:  c(p.raised),
		bgMostVisible:  c(p.high),

		separator: c(p.high),

		destructive:       c(p.bad),
		destructiveSubtle: c(p.bad),
		error:             c(p.bad),
		warningSubtle:     c(p.fg),
		warning:           c(p.warn),
		attention:         c(p.accent),
		busy:              c(p.accent),
		info:              c(p.info),
		infoMoreSubtle:    c(p.subtle),
		infoMostSubtle:    c(p.muted),
		success:           c(p.ok),
		successMoreSubtle: c(p.subtle),
		successMostSubtle: c(p.muted),

		yolo:           c(p.accent),
		plan:           c(p.accent),
		planMoreSubtle: c(p.accentDim),

		diffInsertFg: c(p.ok),
		diffDeleteFg: c(p.bad),

		button:         c(p.accent),
		buttonSubtle:   c(p.high),
		buttonInactive: c(p.raised),
		buttonHovered:  c(cmp.Or(p.accentHover, p.hover)),

		ansiBlack:   c(p.surface),
		ansiRed:     c(p.bad),
		ansiGreen:   c(p.ok),
		ansiYellow:  c(p.warn),
		ansiBlue:    c(p.info),
		ansiMagenta: c(p.accent),
		ansiCyan:    c(p.subtle),
		ansiWhite:   c(p.subtle),

		ansiBrightBlack:   c(p.faint),
		ansiBrightRed:     c(p.bad),
		ansiBrightGreen:   c(p.ok),
		ansiBrightYellow:  c(p.warn),
		ansiBrightBlue:    c(p.info),
		ansiBrightMagenta: c(p.accent),
		ansiBrightCyan:    c(p.info),
		ansiBrightWhite:   c(p.fg),
	}
}
