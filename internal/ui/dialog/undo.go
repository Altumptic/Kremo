package dialog

import (
	"fmt"
	"strings"

	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/ui/common"
	"github.com/Altumptic/Kremo/internal/undo"
)

// UndoID is the identifier for the undo dialog.
const UndoID = "undo"

// NewUndo creates a dialog that asks what to take back of a step. It returns
// nil when there is nothing to choose from.
func NewUndo(com *common.Common, sessionID string, preview undo.Preview) *OptionPicker {
	var back, changed []string
	for _, file := range preview.Files {
		if file.Changed {
			changed = append(changed, file.Path)
		} else {
			back = append(back, file.Path)
		}
	}

	requests := map[string]undo.Request{}
	var options []PickerOption
	add := func(id, title, description string, files, chat, overwrite bool) {
		requests[id] = undo.Request{MessageID: preview.MessageID, Files: files, Chat: chat, Overwrite: overwrite}
		options = append(options, PickerOption{ID: id, Title: title, Description: description})
	}

	files := fmt.Sprintf(i18n.T("Puts back: %s"), strings.Join(back, ", "))
	if len(back) > 0 && !preview.Compacted {
		add("both", "Files and messages", files, true, true, false)
	}
	if len(back) > 0 {
		add("files", "Only files", files, true, false, false)
	}
	if !preview.Compacted {
		add("chat", "Only messages", "Returns your message to the editor. Files stay as they are.", false, true, false)
	}
	if len(changed) > 0 {
		add("all", "Files, and those changed since",
			fmt.Sprintf(i18n.T("Somebody changed these after Kemchyk, and that will be lost: %s"), strings.Join(changed, ", ")),
			true, false, true)
	}
	if len(options) == 0 {
		return nil
	}
	return newOptionPicker(com, UndoID, i18n.T("Undo Last Step"), options, "", func(id string) Action {
		return ActionRunUndo{SessionID: sessionID, Request: requests[id]}
	})
}
