package model

import (
	"context"
	"strings"

	"charm.land/bubbles/v2/key"
	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/passcode"
	"github.com/Altumptic/Kremo/internal/ui/common"
	"github.com/Altumptic/Kremo/internal/ui/logo"
	"github.com/Altumptic/Kremo/internal/ui/util"
	uv "github.com/charmbracelet/ultraviolet"
)

// lockStage is what the lock screen waits for.
type lockStage int

const (
	// lockClosed is the passcode that opens the screen.
	lockClosed lockStage = iota
	// lockChoose is the first passcode of somebody who has none.
	lockChoose
	// lockRepeat is the same passcode once more.
	lockRepeat
)

const lockFieldWidth = 34

// lockScreen covers everything while Kremo is locked, and while the first
// passcode is chosen. It only hides: the agent goes on behind it, and what it
// asks waits there.
type lockScreen struct {
	stage    lockStage
	input    textinput.Model
	chosen   string
	checking bool
	problem  string
	// quitArmed is set after the first ctrl+c.
	quitArmed bool
}

type (
	// lockRequestedMsg says whether there is a passcode to lock with.
	lockRequestedMsg struct {
		on  bool
		err error
	}
	// passcodeCheckedMsg is the answer to the passcode typed in.
	passcodeCheckedMsg struct{ err error }
	// passcodeSetMsg tells how setting the first passcode went.
	passcodeSetMsg struct {
		skipped []string
		err     error
	}
)

// passcodeSetter is a workspace whose data another process keeps, which has
// to encrypt it.
type passcodeSetter interface {
	SetPasscode(ctx context.Context, current, next string) (skipped []string, err error)
}

// Locked reports whether the screen hides the work.
func (m *UI) Locked() bool { return m.lock != nil && m.lock.stage == lockClosed }

// requestLock locks the screen, or offers to choose a passcode first.
func requestLock() tea.Msg {
	on, err := passcode.Enabled()
	return lockRequestedMsg{on: on, err: err}
}

func (m *UI) openLock(stage lockStage) {
	input := textinput.New()
	input.SetVirtualCursor(false)
	input.SetStyles(m.com.Styles.TextInput)
	input.Prompt = ""
	input.EchoMode = textinput.EchoPassword
	input.EchoCharacter = '•'
	input.SetWidth(lockFieldWidth)
	input.Focus()
	m.lock = &lockScreen{stage: stage, input: input}
	m.releasePointerBeneathDialog()
}

// updateLock gives the lock screen what the person does and reports whether
// it took msg. Everything else goes on as usual behind the screen.
func (m *UI) updateLock(msg tea.Msg) (tea.Cmd, bool) {
	switch msg := msg.(type) {
	case lockRequestedMsg:
		switch {
		case msg.err != nil:
			return util.ReportError(msg.err), true
		case m.lock != nil:
		case msg.on:
			m.openLock(lockClosed)
		default:
			m.openLock(lockChoose)
		}
		return nil, true
	case passcodeCheckedMsg:
		if m.lock == nil {
			return nil, true
		}
		if msg.err == nil {
			m.lock = nil
			return nil, true
		}
		m.lock.retry(lockProblem(msg.err))
		return nil, true
	case passcodeSetMsg:
		if msg.err != nil {
			if m.lock != nil {
				m.lock.stage = lockChoose
				m.lock.retry(lockProblem(msg.err))
			}
			return nil, true
		}
		m.lock = nil
		if len(msg.skipped) > 0 {
			return util.ReportInfo(i18n.T("Passcode set. Chats open in another Kremo are encrypted when they are opened next: ") + strings.Join(msg.skipped, ", ")), true
		}
		return util.ReportInfo(i18n.T("Passcode set. Press ctrl+l to lock the screen.")), true
	}
	if m.lock == nil {
		return nil, false
	}
	switch msg := msg.(type) {
	case tea.KeyPressMsg:
		return m.handleLockKey(msg), true
	case tea.PasteMsg:
		if m.lock.checking {
			return nil, true
		}
		var cmd tea.Cmd
		m.lock.input, cmd = m.lock.input.Update(msg)
		return cmd, true
	case tea.KeyMsg, tea.MouseMsg, common.CoalescedWheelMsg:
		return nil, true
	}
	return nil, false
}

func (m *UI) handleLockKey(msg tea.KeyPressMsg) tea.Cmd {
	l := m.lock
	if key.Matches(msg, m.keyMap.Quit) {
		if l.quitArmed {
			m.quitting = true
			return tea.Quit
		}
		l.quitArmed = true
		return nil
	}
	l.quitArmed = false
	if l.checking {
		return nil
	}
	switch msg.String() {
	case "esc":
		if l.stage != lockClosed {
			m.lock = nil
			return nil
		}
		l.input.Reset()
		return nil
	case "enter":
		return m.submitPasscode()
	}
	l.problem = ""
	var cmd tea.Cmd
	l.input, cmd = l.input.Update(msg)
	return cmd
}

func (m *UI) submitPasscode() tea.Cmd {
	l := m.lock
	typed := l.input.Value()
	if typed == "" {
		return nil
	}
	switch l.stage {
	case lockChoose:
		if err := passcode.Validate(typed); err != nil {
			l.retry(lockProblem(err))
			return nil
		}
		l.chosen, l.stage = typed, lockRepeat
		l.input.Reset()
		return nil
	case lockRepeat:
		if typed != l.chosen {
			l.stage = lockChoose
			l.retry(i18n.T("The two differ. Choose it again."))
			return nil
		}
		l.checking = true
		set := passcode.Set
		if w, ok := m.com.Workspace.(passcodeSetter); ok {
			set = w.SetPasscode
		}
		return func() tea.Msg {
			skipped, err := set(context.Background(), "", typed)
			return passcodeSetMsg{skipped: skipped, err: err}
		}
	}
	l.checking = true
	return func() tea.Msg { return passcodeCheckedMsg{err: passcode.Check(typed)} }
}

func (l *lockScreen) retry(problem string) {
	l.input.Reset()
	l.checking = false
	l.chosen = ""
	l.problem = problem
}

// lockProblem is err as a sentence.
func lockProblem(err error) string {
	s := err.Error()
	return strings.ToUpper(s[:1]) + s[1:] + "."
}

// lockCaption says, in the language of the agent, what it is doing meanwhile.
func (m *UI) lockCaption() string {
	var lang config.Language
	if cfg := m.com.Config(); cfg != nil {
		lang = cfg.Options.GetLanguage()
	}
	state := m.programStatus().State
	if lang == config.LanguageUkrainian {
		switch state {
		case tea.ProgramStateBlocked:
			return "Кемчик чекає на вашу відповідь"
		case tea.ProgramStateWorking:
			return "Кемчик працює"
		}
		return "Kremo заблоковано"
	}
	switch state {
	case tea.ProgramStateBlocked:
		return i18n.T("Kemchyk is waiting for your answer")
	case tea.ProgramStateWorking:
		return i18n.T("Kemchyk is working")
	}
	return i18n.T("Kremo is locked")
}

// drawLock draws the lock screen over the whole of area.
func (m *UI) drawLock(scr uv.Screen, area uv.Rectangle) *tea.Cursor {
	t := m.com.Styles
	l := m.lock

	title, hint := m.lockCaption(), i18n.T("enter unlock   ctrl+c quit")
	var notes []string
	switch l.stage {
	case lockChoose:
		title, hint = i18n.T("Choose a passcode"), i18n.T("enter next   esc cancel")
		notes = []string{
			i18n.T("It locks the screen with ctrl+l and encrypts your chats, settings and keys."),
			i18n.T("A forgotten passcode cannot be recovered, and neither can the data."),
		}
	case lockRepeat:
		title, hint = i18n.T("Repeat the passcode"), i18n.T("enter set   esc cancel")
	}
	if l.quitArmed {
		hint = i18n.T("Press ctrl+c again to quit")
	}

	width := area.Dx()
	line := func(s lipgloss.Style, text string) string {
		return s.Width(min(width, 78)).Align(lipgloss.Center).Render(text)
	}
	below := t.Dialog.OAuth.ErrorText.UnsetPadding().UnsetMargins()
	status := l.problem
	if l.checking {
		below, status = t.Welcome.Hint, i18n.T("Checking...")
		if l.stage == lockRepeat {
			status = i18n.T("Encrypting...")
		}
	}

	field := lipgloss.NewStyle().
		Border(lipgloss.RoundedBorder()).
		BorderForeground(t.Welcome.GhostThread).
		Padding(0, 1)
	l.input.SetWidth(max(1, min(lockFieldWidth, width-field.GetHorizontalFrameSize()-1)))
	box := field.Render(lipgloss.NewStyle().Width(l.input.Width() + 1).Render(l.input.View()))

	// Its own margin says where the field starts, however the rest is centered.
	margin := max(0, (min(width, 78)-lipgloss.Width(box))/2)
	box = lipgloss.NewStyle().MarginLeft(margin).Width(min(width, 78)).Render(box)
	parts := []string{line(t.Welcome.Greeting, title)}
	for _, n := range notes {
		parts = append(parts, line(t.Welcome.Text, n))
	}
	parts = append(parts, "", box, line(below, status), line(t.Welcome.Hint, hint))
	if height := lipgloss.Height(lipgloss.JoinVertical(lipgloss.Center, parts...)); area.Dy() >= height+logo.KemchykHeight+1 {
		parts = append([]string{logo.Kemchyk(logo.KemchykOpts{
			Light:  t.Welcome.GhostLight,
			Body:   t.Welcome.GhostBody,
			Shade:  t.Welcome.GhostShade,
			Thread: t.Welcome.GhostThread,
		}), ""}, parts...)
	}

	// Where the field ends up, for the cursor.
	view := lipgloss.JoinVertical(lipgloss.Center, parts...)
	top := 0
	for _, p := range parts {
		if p == box {
			break
		}
		top += lipgloss.Height(p)
	}
	rect := common.CenterRect(area, lipgloss.Width(view), lipgloss.Height(view))
	uv.NewStyledString(view).Draw(scr, rect)

	cur := l.input.Cursor()
	if cur == nil || l.checking {
		return nil
	}
	cur.X += rect.Min.X + margin + field.GetBorderLeftSize() + field.GetPaddingLeft()
	cur.Y += rect.Min.Y + top + field.GetBorderTopSize()
	if !(uv.Position{X: cur.X, Y: cur.Y}).In(area) {
		return nil
	}
	return cur
}
