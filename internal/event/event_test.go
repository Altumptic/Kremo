package event

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestTelemetryDisabled(t *testing.T) {
	t.Parallel()

	Init()
	SetNonInteractive(true)
	SetContinueBySessionID(true)
	SetContinueLastSession(true)
	send("test event", "k", "v")
	Error("test error")
	AppInitialized()
	AppExited()
	Flush()

	require.Empty(t, GetID())
}
