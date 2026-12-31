package logo

import (
	"testing"

	"charm.land/lipgloss/v2"
	"github.com/stretchr/testify/require"
)

// TestKemchykIsRectangular guards the drawing: one short row would shift
// everything placed beside it.
func TestKemchykIsRectangular(t *testing.T) {
	t.Parallel()

	for i, row := range kemchyk {
		require.Len(t, row, KemchykWidth, "row %d", i)
	}
	require.Zero(t, len(kemchyk)%2, "two rows of pixels make one row of text")

	c := lipgloss.Color("#ffffff")
	out := Kemchyk(KemchykOpts{Light: c, Body: c, Shade: c, Thread: c})
	require.Equal(t, KemchykWidth, lipgloss.Width(out))
	require.Equal(t, KemchykHeight, lipgloss.Height(out))
}
