package model

import (
	tea "charm.land/bubbletea/v2"
	"github.com/Altumptic/Kremo/internal/agent/notify"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/pubsub"
	"github.com/Altumptic/Kremo/internal/ui/dialog"
)

// programStatusApp is the stable program name reported to the terminal.
const programStatusApp = "kremo"

// programStatus reports what Kremo is doing to terminals that support the
// Program Status Protocol (OSC 7501), so they can show whether Kremo is
// working, waiting on the user, or finished. Terminals without support
// ignore it.
func (m *UI) programStatus() *tea.ProgramStatus {
	ps := &tea.ProgramStatus{State: tea.ProgramStateIdle, App: programStatusApp}
	switch {
	case m.dialog != nil && m.dialog.ContainsDialog(dialog.PermissionsID):
		ps.State = tea.ProgramStateBlocked
		ps.Kind = tea.ProgramStatusKindPermission
		ps.Message = i18n.T("Permission required")
	case m.hasPendingQuestion():
		ps.State = tea.ProgramStateBlocked
		ps.Kind = tea.ProgramStatusKindQuestion
		ps.Message = i18n.T("Questions need your input")
	case m.dialog != nil && m.dialog.ContainsDialog(dialog.AWSSSOID):
		ps.State = tea.ProgramStateBlocked
		ps.Kind = tea.ProgramStatusKindAuth
		ps.Message = i18n.T("AWS sign-in required")
	case m.isAgentBusy():
		ps.State = tea.ProgramStateWorking
	case m.turnOutcome != "":
		ps.State = m.turnOutcome
	}
	return ps
}

func (m *UI) hasPendingQuestion() bool {
	_, ok := m.activeInline.(*dialog.QuestionForm)
	return ok
}

// trackTurnOutcome records how the open session's last run ended until the
// user returns to the window or submits something new.
func (m *UI) trackTurnOutcome(msg tea.Msg) {
	switch msg := msg.(type) {
	case tea.FocusMsg:
		m.turnOutcome = ""
	case pubsub.Event[notify.RunComplete]:
		if msg.Payload.SessionID != m.currentSessionID() {
			return
		}
		switch {
		case msg.Payload.Cancelled:
			m.turnOutcome = ""
		case msg.Payload.Error != "":
			m.turnOutcome = tea.ProgramStateError
		default:
			m.turnOutcome = tea.ProgramStateDone
		}
	}
}
