// Package brand holds the artwork of the pages Kremo shows in a browser.
package brand

import (
	_ "embed"
	"encoding/base64"
	"html/template"

	"charm.land/lipgloss/v2"
)

// Red is the red of Altumptic, the only colour of the commands' output. The
// rest is the terminal's own, which may be dark or light.
var Red = lipgloss.Color("#c81e2b")

// Quiet is text of less weight, in the terminal's own colour.
var Quiet = lipgloss.NewStyle().Faint(true)

// Mascot is Kemchyk on the tile of the application icon, an SVG that takes the
// size of its box. It is brand/icon/icon-small.svg without a fixed size.
//
//go:embed mascot.svg
var Mascot template.HTML

// Border is a line of embroidery as wide as its box.
//
//go:embed border.svg
var Border template.HTML

// Favicon is [Mascot] as an address for the icon of a page.
func Favicon() template.URL {
	return template.URL("data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte(Mascot)))
}
