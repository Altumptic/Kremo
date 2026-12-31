package dialog

import (
	"slices"

	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/ui/common"
	"github.com/Altumptic/Kremo/internal/ui/notification"
)

// NotificationsID is the identifier for the notification style picker dialog.
const NotificationsID = "notifications"

// AllNotificationStyles lists all available notification styles in order.
var AllNotificationStyles = []PickerOption{
	{ID: "auto", Title: "Auto", Description: "Automatically detect the best backend"},
	{ID: "native", Title: "Native", Description: "Use system notifications (macOS/Linux/Windows)"},
	{ID: "osc", Title: "OSC", Description: "Use terminal OSC escape sequences"},
	{ID: "bell", Title: "Bell", Description: "Use terminal bell character"},
	{ID: "disabled", Title: "Disabled", Description: "Turn off notifications"},
}

// NewNotifications creates a new notification style picker dialog.
func NewNotifications(com *common.Common) *OptionPicker {
	current := "auto"
	if cfg := com.Config(); cfg != nil && cfg.Options != nil && cfg.Options.Notifications != "" {
		current = cfg.Options.Notifications
	}

	// Native OS notifications don't build on every platform
	// (illumos/solaris); hide the option where it can't work.
	options := slices.DeleteFunc(slices.Clone(AllNotificationStyles), func(o PickerOption) bool {
		return o.ID == "native" && !notification.NativeSupported
	})
	return newOptionPicker(com, NotificationsID, i18n.T("Notification Style"), options, current, func(id string) Action {
		return ActionSelectNotificationStyle{Style: id}
	})
}
