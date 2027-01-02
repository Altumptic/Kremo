package logo

import (
	"testing"

	"charm.land/lipgloss/v2"
	"github.com/stretchr/testify/require"
)

func TestFoxDrawing(t *testing.T) {
	t.Parallel()

	for i, row := range foxPixels {
		require.Len(t, row, FoxWidth, "row %d", i)
		for _, pixel := range []byte(row) {
			require.True(t, pixel == '.' || int(pixel-'a') < len(foxColors), "row %d has %q", i, pixel)
		}
	}
	require.Zero(t, len(foxPixels)%2, "two rows of pixels make one row of text")

	out := Fox()
	require.Equal(t, FoxWidth, lipgloss.Width(out))
	require.Equal(t, FoxHeight, lipgloss.Height(out))
}
