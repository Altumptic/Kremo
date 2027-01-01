package backend

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestShellRunsStopOnlyTheirSession(t *testing.T) {
	t.Parallel()
	var runs shellRuns
	first, stopFirst := context.WithCancel(t.Context())
	second, stopSecond := context.WithCancel(t.Context())
	other, stopOther := context.WithCancel(t.Context())
	defer stopFirst()
	defer stopSecond()
	defer stopOther()
	runs.add("a", stopFirst)
	forget := runs.add("a", stopSecond)
	runs.add("b", stopOther)

	forget()
	runs.cancel("a")
	require.Error(t, first.Err())
	require.NoError(t, second.Err(), "a finished command is not held any more")
	require.NoError(t, other.Err())
}
