package dialog

import (
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/ui/common"
	"github.com/Altumptic/Kremo/internal/ui/styles"
	"github.com/stretchr/testify/require"
)

// TestLanguageDialogPicks verifies the picker offers only the languages the
// agent speaks, starts on the current one and reports the choice.
func TestLanguageDialogPicks(t *testing.T) {
	t.Parallel()

	s := styles.CharmtonePantera()
	d := NewLanguage(&common.Common{Styles: &s, Workspace: notificationsTestWorkspace{}})
	require.Equal(t, LanguageID, d.ID())
	require.Len(t, d.list.FilteredItems(), 3)

	pick := func() config.Language {
		action, ok := d.HandleMsg(tea.KeyPressMsg{Code: tea.KeyEnter}).(ActionSelectLanguage)
		require.True(t, ok)
		return action.Language
	}
	require.Equal(t, config.LanguageAuto, pick())
	d.HandleMsg(tea.KeyPressMsg{Code: tea.KeyDown})
	d.HandleMsg(tea.KeyPressMsg{Code: tea.KeyDown})
	require.Equal(t, config.LanguageUkrainian, pick())
}
