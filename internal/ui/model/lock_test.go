package model

import (
	"path/filepath"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/Altumptic/Iskro/internal/passcode"
	"github.com/Altumptic/Iskro/internal/vault"
	"github.com/charmbracelet/x/ansi"
	"github.com/stretchr/testify/require"
)

func TestLockHidesTheScreenUntilThePasscode(t *testing.T) {
	t.Setenv("ISKRO_GLOBAL_DATA", filepath.Join(t.TempDir(), "data"))
	vault.Reset()
	t.Cleanup(vault.Reset)

	u := newTestUI()
	u.com.Workspace = &testWorkspace{}
	u.keyMap = DefaultKeyMap()
	u.status = NewStatus(u.com, u)
	u.textarea.SetValue("secret draft")
	u.updateLayoutAndSize()

	// run feeds msg, and what its command answers, to the UI.
	run := func(msg tea.Msg) {
		t.Helper()
		for msg != nil {
			_, cmd := u.Update(msg)
			msg = nil
			if cmd == nil {
				return
			}
			switch answer := cmd().(type) {
			case lockRequestedMsg, passcodeCheckedMsg, passcodeSetMsg:
				msg = answer
			}
		}
	}
	press := func(code rune, mod tea.KeyMod) { run(tea.KeyPressMsg{Code: code, Mod: mod}) }
	lock := func() { run(u.handleKeyPressMsg(tea.KeyPressMsg{Code: 'l', Mod: tea.ModCtrl})()) }
	typed := func(s string) {
		for _, r := range s {
			run(tea.KeyPressMsg{Code: r, Text: string(r)})
		}
		press(tea.KeyEnter, 0)
	}
	screen := func() string {
		v := u.View()
		if u.lock != nil {
			require.Equal(t, "iskro", v.WindowTitle)
			require.Empty(t, v.Images)
		}
		return ansi.Strip(v.Content)
	}
	require.Contains(t, screen(), "secret draft")

	// Without a passcode it offers to choose one.
	lock()
	require.Contains(t, screen(), "Choose a passcode")
	require.False(t, u.Locked())
	typed("123")
	require.Contains(t, screen(), "A passcode needs")
	typed("1234")
	typed("4321")
	require.Contains(t, screen(), "The two differ")
	typed("1234")
	typed("1234")
	require.Nil(t, u.lock)
	require.NoError(t, passcode.Check("1234"))

	lock()
	require.True(t, u.Locked())
	require.NotContains(t, screen(), "secret")
	require.NotContains(t, screen(), "iskro-test")

	// Nothing reaches what is behind it.
	press(tea.KeyEscape, 0)
	press('p', tea.ModCtrl)
	run(tea.PasteMsg{Content: "pasted"})
	run(tea.MouseClickMsg{X: 5, Y: 5, Button: tea.MouseLeft})
	require.True(t, u.Locked())
	require.False(t, u.dialog.HasDialogs())
	require.Equal(t, "secret draft", u.textarea.Value())
	require.NotContains(t, screen(), "pasted")

	typed("") // Submits the paste, which is wrong.
	require.True(t, u.Locked())
	require.Contains(t, screen(), "Wrong passcode")
	typed("1234")
	require.False(t, u.Locked())
	require.Contains(t, screen(), "secret draft")
}

func TestLockFitsSmallScreens(t *testing.T) {
	t.Parallel()
	u := newTestUI()
	u.com.Workspace = &testWorkspace{}
	for _, size := range [][2]int{{200, 60}, {80, 24}, {40, 12}, {20, 6}, {6, 3}, {1, 1}} {
		u.width, u.height = size[0], size[1]
		for _, stage := range []lockStage{lockClosed, lockChoose, lockRepeat} {
			u.openLock(stage)
			require.NotPanics(t, func() { u.View() })
		}
	}
}

func TestLockFieldIsCentered(t *testing.T) {
	t.Parallel()
	u := newTestUI()
	u.com.Workspace = &testWorkspace{}
	for _, width := range []int{60, 79, 100, 118, 200} {
		u.width, u.height = width, 40
		u.openLock(lockClosed)
		for line := range strings.SplitSeq(ansi.Strip(u.View().Content), "\n") {
			before, rest, found := strings.Cut(line, "╭")
			if !found {
				continue
			}
			field, _, _ := strings.Cut(rest, "╮")
			left := ansi.StringWidth(before)
			right := width - left - ansi.StringWidth(field) - 2
			require.InDelta(t, left, right, 2, "width %d", width)
		}
	}
}
