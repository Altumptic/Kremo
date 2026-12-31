package logo

import (
	"image/color"
	"strings"

	"charm.land/lipgloss/v2"
)

// kemchyk is the mascot, one character per pixel: 1 to 3 are the body from
// light to shade, e is an eye and r the red thread of the hem. Two rows of
// pixels make one row of text.
var kemchyk = [...]string{
	"........1111........",
	"......11111122......",
	".....1111112222.....",
	"....111111122222....",
	"....111111122222....",
	"...11111111222222...",
	"..1111ee1122ee3333..",
	"..111eee1222eee333..",
	"..111eee2222eee333..",
	"..2222ee2222ee3333..",
	"...22222222223333...",
	"...22222222233333...",
	"...22222222233333...",
	"..1111122222223333..",
	".111111122222223333.",
	".111111111222222222.",
	"r111rr111rr222rr2222",
	"rr1rrrr1rrrr2rrrr2rr",
	"r111rr111rr222rr2222",
	"11111111111222222222",
	"22222222222222333333",
	".222222222233333333.",
	"..3333333333333333..",
	".....3333333333.....",
}

// KemchykWidth and KemchykHeight are the size of the drawing in cells.
const (
	KemchykWidth  = 20
	KemchykHeight = len(kemchyk) / 2
)

// KemchykOpts are the colors of the mascot.
type KemchykOpts struct {
	Light, Body, Shade color.Color
	Thread             color.Color
}

// Kemchyk draws the mascot in half blocks. The eyes are holes, so they take
// the color of whatever is behind.
func Kemchyk(o KemchykOpts) string {
	colors := map[byte]color.Color{'1': o.Light, '2': o.Body, '3': o.Shade, 'r': o.Thread}

	var b strings.Builder
	for y := 0; y < len(kemchyk); y += 2 {
		if y > 0 {
			b.WriteByte('\n')
		}
		top, bottom := kemchyk[y], kemchyk[y+1]
		for x := 0; x < len(top); {
			// Equal neighbors share one run of styling.
			end := x + 1
			for end < len(top) && top[end] == top[x] && bottom[end] == bottom[x] {
				end++
			}
			upper, lower := colors[top[x]], colors[bottom[x]]
			style, block := lipgloss.NewStyle(), " "
			switch {
			case upper != nil && lower != nil:
				style, block = style.Foreground(upper).Background(lower), "▀"
			case upper != nil:
				style, block = style.Foreground(upper), "▀"
			case lower != nil:
				style, block = style.Foreground(lower), "▄"
			}
			b.WriteString(style.Render(strings.Repeat(block, end-x)))
			x = end
		}
	}
	return b.String()
}
