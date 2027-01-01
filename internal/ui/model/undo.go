package model

import (
	"context"
	"fmt"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/ui/dialog"
	"github.com/Altumptic/Kremo/internal/ui/util"
	"github.com/Altumptic/Kremo/internal/undo"
)

// undoPreviewMsg carries what undoing the latest step would do.
type undoPreviewMsg struct {
	sessionID string
	preview   undo.Preview
}

// undoneMsg reports a step that was taken back.
type undoneMsg struct {
	sessionID string
	result    undo.Result
}

// askUndo looks up what the latest step changed and then asks about it.
func (m *UI) askUndo(sessionID string) tea.Cmd {
	ws := m.com.Workspace
	return func() tea.Msg {
		preview, err := ws.UndoPreview(context.Background(), sessionID, "")
		if err != nil {
			return util.ReportError(err)()
		}
		return undoPreviewMsg{sessionID: sessionID, preview: preview}
	}
}

// openUndoDialog asks what to take back.
func (m *UI) openUndoDialog(msg undoPreviewMsg) tea.Cmd {
	if !m.hasSession() || m.session.ID != msg.sessionID {
		return nil
	}
	picker := dialog.NewUndo(m.com, msg.sessionID, msg.preview)
	if picker == nil {
		return util.ReportError(undo.ErrCompacted)
	}
	m.dialog.OpenDialog(picker)
	return nil
}

func (m *UI) runUndo(action dialog.ActionRunUndo) tea.Cmd {
	ws := m.com.Workspace
	return m.afterStop(func() tea.Msg {
		result, err := ws.Undo(context.Background(), action.SessionID, action.Request)
		if err != nil {
			return util.ReportError(err)()
		}
		return undoneMsg{sessionID: action.SessionID, result: result}
	})
}

// finishUndo shows the chat as it is now, with the message that was taken
// back in the editor unless something is written there already.
func (m *UI) finishUndo(msg undoneMsg) tea.Cmd {
	note := i18n.T("The step is undone.")
	if len(msg.result.Restored) > 0 {
		note = fmt.Sprintf(i18n.T("Put back: %s"), strings.Join(msg.result.Restored, ", "))
	}
	cmds := []tea.Cmd{util.ReportInfo(note)}
	if len(msg.result.Kept) > 0 {
		cmds = []tea.Cmd{util.ReportWarn(fmt.Sprintf(i18n.T("Changed after Kemchyk and left alone: %s"), strings.Join(msg.result.Kept, ", ")))}
	}
	if m.hasSession() && m.session.ID == msg.sessionID {
		cmds = append(cmds, m.loadSession(msg.sessionID))
		if msg.result.Prompt != "" && m.textarea.Value() == "" {
			cmds = append(cmds, util.CmdHandler(openEditorMsg{Text: msg.result.Prompt}))
		}
	}
	return tea.Batch(cmds...)
}
