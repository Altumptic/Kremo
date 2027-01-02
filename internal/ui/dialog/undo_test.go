package dialog

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/ui/common"
	"github.com/Altumptic/Iskro/internal/ui/styles"
	"github.com/Altumptic/Iskro/internal/undo"
)

func undoOptions(t *testing.T, preview undo.Preview) map[string]undo.Request {
	t.Helper()
	sty := styles.CharmtonePantera()
	picker := NewUndo(&common.Common{Styles: &sty}, "s", preview)
	if picker == nil {
		return nil
	}
	got := map[string]undo.Request{}
	for _, option := range picker.options {
		action, ok := picker.pick(option.ID).(ActionRunUndo)
		require.True(t, ok)
		require.Equal(t, "s", action.SessionID)
		got[option.ID] = action.Request
	}
	return got
}

func TestUndoOffersWhatCanBeUndone(t *testing.T) {
	t.Parallel()
	require.Equal(t, map[string]undo.Request{
		"both":  {MessageID: "m", Files: true, Chat: true},
		"files": {MessageID: "m", Files: true},
		"chat":  {MessageID: "m", Chat: true},
	}, undoOptions(t, undo.Preview{MessageID: "m", Files: []undo.File{{Path: "a"}}}))

	require.Equal(t, map[string]undo.Request{
		"chat": {MessageID: "m", Chat: true},
		"all":  {MessageID: "m", Files: true, Overwrite: true},
	}, undoOptions(t, undo.Preview{MessageID: "m", Files: []undo.File{{Path: "a", Changed: true}}}))

	require.Empty(t, undoOptions(t, undo.Preview{MessageID: "m", Compacted: true}), "nothing is left to offer")
}
