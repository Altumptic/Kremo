package logo

import (
	"image/color"
	"strings"

	"charm.land/lipgloss/v2"
)

// FoxWidth and FoxHeight are the size of the fox in cells.
const (
	FoxWidth  = 24
	FoxHeight = len(foxPixels) / 2
)

// Fox draws the fox of the logo in half blocks. It has the colors of the logo
// in every theme.
func Fox() string {
	var b strings.Builder
	for y := 0; y < len(foxPixels); y += 2 {
		if y > 0 {
			b.WriteByte('\n')
		}
		top, bottom := foxPixels[y], foxPixels[y+1]
		for x := 0; x < len(top); {
			// Equal neighbors share one run of styling.
			end := x + 1
			for end < len(top) && top[end] == top[x] && bottom[end] == bottom[x] {
				end++
			}
			upper, lower := top[x], bottom[x]
			style, block := lipgloss.NewStyle(), " "
			switch {
			case upper != '.' && lower != '.':
				style, block = style.Foreground(foxColor(upper)).Background(foxColor(lower)), "▀"
			case upper != '.':
				style, block = style.Foreground(foxColor(upper)), "▀"
			case lower != '.':
				style, block = style.Foreground(foxColor(lower)), "▄"
			}
			b.WriteString(style.Render(strings.Repeat(block, end-x)))
			x = end
		}
	}
	return b.String()
}

func foxColor(pixel byte) color.Color { return lipgloss.Color(foxColors[pixel-'a']) }
