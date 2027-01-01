package activity

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestScale(t *testing.T) {
	t.Parallel()
	require.Equal(t, 0, Scale(nil)(5))
	require.Equal(t, Levels, Scale([]float64{0, 7})(7), "a lone day is a busy one")
	// One huge day leaves the others their shades.
	values := []float64{0, 10, 20, 30, 40, 40, 40, 40, 40, 40, 1_000_000}
	scale := Scale(values)
	require.Equal(t, []int{0, 1, 2, 3, 4, 4}, []int{scale(0), scale(10), scale(20), scale(30), scale(40), scale(1_000_000)})
	require.Equal(t, 1, scale(0.001))
}

func TestShort(t *testing.T) {
	t.Parallel()
	for n, want := range map[int64]string{0: "0", 950: "950", 999: "999", 1000: "1K", 1234: "1.2K", 99_949: "99.9K", 123_456: "123K", 999_600: "1M", 34_000_000: "34M", 5_200_000_000: "5.2B"} {
		require.Equal(t, want, Short(n))
	}
	require.Equal(t, "$0.00", Money(0))
	require.Equal(t, "<$0.01", Money(0.004))
	require.Equal(t, "$12.35", Money(12.345678))
}
