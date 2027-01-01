package dialog

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestTimeAgo(t *testing.T) {
	for since, want := range map[time.Duration]string{
		-time.Second:     "just now",
		59 * time.Second: "just now",
		5 * time.Minute:  "5m ago",
		3 * time.Hour:    "3h ago",
		50 * time.Hour:   "2d ago",
	} {
		require.Equal(t, want, timeAgo(since))
	}
}
