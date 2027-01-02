package dialog

import (
	"cmp"
	"fmt"
	"image"
	"log/slog"
	"slices"
	"strings"
	"time"

	"charm.land/bubbles/v2/help"
	"charm.land/bubbles/v2/key"
	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"charm.land/catwalk/v3/pkg/catwalk"
	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/ui/common"
	"github.com/Altumptic/Kremo/internal/ui/util"
	uv "github.com/charmbracelet/ultraviolet"
)

// ModelType represents the type of model to select.
type ModelType int

const (
	ModelTypeLarge ModelType = iota
	ModelTypeSmall
	ModelTypeWorker
	// The types below choose the model of one Strata level. Tab doesn't go
	// through them: the Strata dialog opens the list for the level it is on.
	ModelTypeBase
	ModelTypeRidge
	ModelTypePeak
	ModelTypeSummit
)

// StrataModelType returns the type that chooses the model of a level.
func StrataModelType(level config.StrataLevel) (ModelType, bool) {
	i := slices.Index(config.StrataLevels, level)
	return ModelTypeBase + ModelType(i), i >= 0
}

// strataLevel returns the level a type chooses the model of, or none.
func (mt ModelType) strataLevel() config.StrataLevel {
	if i := int(mt - ModelTypeBase); i >= 0 && i < len(config.StrataLevels) {
		return config.StrataLevels[i]
	}
	return config.StrataOff
}

// modelTypes lists the model types in the order tab goes through them.
var modelTypes = []ModelType{ModelTypeLarge, ModelTypeSmall, ModelTypeWorker}

// String returns the string representation of the [ModelType].
func (mt ModelType) String() string {
	switch mt {
	case ModelTypeLarge:
		return i18n.T("Large Task")
	case ModelTypeSmall:
		return i18n.T("Small Task")
	case ModelTypeWorker:
		return i18n.T("Worker")
	default:
		if level := mt.strataLevel(); level != config.StrataOff {
			return level.Title()
		}
		return i18n.T("Unknown")
	}
}

// Config returns the corresponding config model type.
func (mt ModelType) Config() config.SelectedModelType {
	switch mt {
	case ModelTypeLarge:
		return config.SelectedModelTypeLarge
	case ModelTypeSmall:
		return config.SelectedModelTypeSmall
	case ModelTypeWorker:
		return config.SelectedModelTypeWorker
	default:
		return mt.strataLevel().ModelSlot()
	}
}

// Placeholder returns the input placeholder for the model type.
func (mt ModelType) Placeholder() string {
	switch mt {
	case ModelTypeLarge:
		return i18n.T(largeModelInputPlaceholder)
	case ModelTypeSmall:
		return i18n.T(smallModelInputPlaceholder)
	case ModelTypeWorker:
		return i18n.T(workerModelInputPlaceholder)
	default:
		if level := mt.strataLevel(); level != config.StrataOff {
			return fmt.Sprintf(i18n.T("Choose a model for %s"), level.Title())
		}
		return ""
	}
}

const (
	onboardingModelInputPlaceholder = "Find your fave"
	largeModelInputPlaceholder      = "Choose a model for large, complex tasks"
	smallModelInputPlaceholder      = "Choose a model for small, simple tasks"
	workerModelInputPlaceholder     = "Choose a cheaper model that does the work"
)

// ModelsID is the identifier for the model selection dialog.
const ModelsID = "models"

const (
	defaultModelsDialogMaxWidth = 73
	onboardingLogoHeight        = 4
)

// onboardingTopGap returns the empty lines kept between the logo and the
// onboarding content. It shrinks on short terminals so the list keeps a
// usable number of rows.
func onboardingTopGap(height int) int {
	switch {
	case height >= 45:
		return 6
	case height >= 30:
		return 4
	default:
		return 2
	}
}

// Models represents a model selection dialog.
type Models struct {
	com          *common.Common
	isOnboarding bool

	modelType ModelType

	keyMap struct {
		Tab      key.Binding
		UpDown   key.Binding
		Select   key.Binding
		Edit     key.Binding
		Hide     key.Binding
		Hidden   key.Binding
		Next     key.Binding
		Previous key.Binding
		Close    key.Binding
	}
	list     *ModelsList
	input    textinput.Model
	help     help.Model
	listArea image.Rectangle

	lastClickTime time.Time
	lastClickID   string

	// showHidden lists the models the user left out too, to bring them back.
	showHidden bool
}

var _ Dialog = (*Models)(nil)

// NewModels creates a new Models dialog.
func NewModels(com *common.Common, isOnboarding bool) (*Models, error) {
	t := com.Styles
	m := &Models{}
	m.com = com
	m.isOnboarding = isOnboarding

	help := help.New()
	help.Styles = t.DialogHelpStyles()

	m.help = help
	m.list = NewModelsList(t)
	m.list.Focus()
	m.list.SetSelected(0)

	m.input = textinput.New()
	m.input.SetVirtualCursor(false)
	m.input.Placeholder = i18n.T(onboardingModelInputPlaceholder)
	m.input.SetStyles(com.Styles.TextInput)
	m.input.Focus()

	m.keyMap.Tab = key.NewBinding(
		key.WithKeys("tab", "shift+tab"),
		key.WithHelp("tab", i18n.T("toggle type")),
	)
	m.keyMap.Select = key.NewBinding(
		key.WithKeys("enter", "ctrl+y"),
		key.WithHelp("enter", i18n.T("confirm")),
	)
	m.keyMap.Edit = key.NewBinding(
		key.WithKeys("ctrl+e"),
		key.WithHelp("ctrl+e", i18n.T("edit")),
	)
	m.keyMap.Hide = key.NewBinding(
		key.WithKeys("ctrl+x"),
		key.WithHelp("ctrl+x", i18n.T("hide")),
	)
	m.keyMap.Hidden = key.NewBinding(
		key.WithKeys("ctrl+o"),
		key.WithHelp("ctrl+o", i18n.T("hidden ones")),
	)
	m.keyMap.Hide.SetEnabled(!isOnboarding)
	m.keyMap.Hidden.SetEnabled(!isOnboarding)
	m.keyMap.UpDown = upDownKey("choose")
	m.keyMap.Next = key.NewBinding(
		key.WithKeys("down", "ctrl+n"),
		key.WithHelp("↓", i18n.T("next item")),
	)
	m.keyMap.Previous = key.NewBinding(
		key.WithKeys("up", "ctrl+p"),
		key.WithHelp("↑", i18n.T("previous item")),
	)
	m.keyMap.Close = CloseKey()
	// Onboarding cannot be left before a model is chosen.
	m.keyMap.Close.SetEnabled(!isOnboarding)

	if err := m.setProviderItems(); err != nil {
		return nil, err
	}

	return m, nil
}

// ID implements Dialog.
func (m *Models) ID() string {
	return ModelsID
}

// ReloadProviders rebuilds the list from catalogs refreshed while the
// dialog was open, keeping the highlighted model.
func (m *Models) ReloadProviders() error {
	var selectedID string
	if item, ok := m.list.SelectedItem().(*ModelItem); ok {
		selectedID = item.ID()
	}
	if err := m.setProviderItems(); err != nil {
		return err
	}
	if m.list.SetSelectedItem(selectedID) {
		m.list.ScrollToSelected()
	}
	return nil
}

// HandleMsg implements Dialog.
func (m *Models) HandleMsg(msg tea.Msg) Action {
	switch msg := msg.(type) {
	case tea.KeyPressMsg:
		switch {
		case key.Matches(msg, m.keyMap.Close):
			return ActionClose{}
		case key.Matches(msg, m.keyMap.Previous):
			m.list.Focus()
			if m.list.IsSelectedFirst() {
				m.list.SelectLast()
			} else {
				m.list.SelectPrev()
			}
			m.list.ScrollToSelected()
		case key.Matches(msg, m.keyMap.Next):
			m.list.Focus()
			if m.list.IsSelectedLast() {
				m.list.SelectFirst()
			} else {
				m.list.SelectNext()
			}
			m.list.ScrollToSelected()
		case key.Matches(msg, m.keyMap.Select, m.keyMap.Edit):
			selectedItem := m.list.SelectedItem()
			if selectedItem == nil {
				break
			}

			modelItem, ok := selectedItem.(*ModelItem)
			if !ok {
				break
			}

			isEdit := key.Matches(msg, m.keyMap.Edit)

			return ActionSelectModel{
				Provider:       modelItem.prov,
				Model:          modelItem.SelectedModel(),
				ModelType:      modelItem.SelectedModelType(),
				ReAuthenticate: isEdit,
			}
		case key.Matches(msg, m.keyMap.Hide):
			item, ok := m.list.SelectedItem().(*ModelItem)
			if !ok || item.model.ID == "" {
				break
			}
			provider, model := string(item.prov.ID), item.model.ID
			hide := !m.com.Config().Options.HidesModel(provider, model)
			if hide && !m.showHidden {
				// The next one takes its place under the cursor.
				m.list.SelectNext()
			}
			return ActionHideModel{Provider: provider, Model: model, Hide: hide}
		case key.Matches(msg, m.keyMap.Hidden):
			m.showHidden = !m.showHidden
			if err := m.ReloadProviders(); err != nil {
				return ActionCmd{util.ReportError(err)}
			}
		case key.Matches(msg, m.keyMap.Tab):
			if m.isOnboarding || m.modelType.strataLevel() != config.StrataOff {
				break
			}
			step := 1
			if msg.String() == "shift+tab" {
				step = len(modelTypes) - 1
			}
			m.modelType = modelTypes[(int(m.modelType)+step)%len(modelTypes)]
			if err := m.setProviderItems(); err != nil {
				return ActionCmd{util.ReportError(err)}
			}
		default:
			prevValue := m.input.Value()
			var cmd tea.Cmd
			m.input, cmd = m.input.Update(msg)
			value := m.input.Value()
			if value != prevValue {
				m.list.Focus()
				m.list.SetFilter(value)
				m.list.SelectFirst()
				m.list.ScrollToTop()
			}
			return ActionCmd{cmd}
		}
	case common.CoalescedWheelMsg:
		if image.Pt(msg.Mouse.X, msg.Mouse.Y).In(m.listArea) {
			m.list.ScrollBy(int(msg.DeltaY))
		}
	case tea.MouseClickMsg:
		return m.handleMouseClick(msg)
	}
	return nil
}

// handleMouseClick selects a model item under the pointer and selects it
// for use on a quick second click, matching the sessions dialog
// behavior. Clicks on group headers, spacers, and the scrollbar column
// neither select nor reset the double-click state.
func (m *Models) handleMouseClick(msg tea.MouseClickMsg) Action {
	if msg.Button != tea.MouseLeft {
		m.resetMouseClick()
		return nil
	}
	area := m.listArea
	area.Max.X = min(area.Max.X, area.Min.X+m.list.Width())
	point := image.Pt(msg.X, msg.Y)
	if !point.In(area) {
		m.resetMouseClick()
		return nil
	}
	index, _ := m.list.ItemIndexAtPosition(point.X-area.Min.X, point.Y-area.Min.Y)
	if index < 0 {
		m.resetMouseClick()
		return nil
	}
	modelItem, ok := m.list.ItemAt(index).(*ModelItem)
	if !ok {
		m.resetMouseClick()
		return nil
	}
	m.list.Focus()
	m.list.List.SetSelected(index)
	m.list.ScrollToSelected()
	now := time.Now()
	if m.lastClickID == modelItem.ID() && now.Sub(m.lastClickTime) <= sessionDoubleClickThreshold {
		m.resetMouseClick()
		return ActionSelectModel{
			Provider:  modelItem.prov,
			Model:     modelItem.SelectedModel(),
			ModelType: modelItem.SelectedModelType(),
		}
	}
	m.lastClickTime = now
	m.lastClickID = modelItem.ID()
	return nil
}

func (m *Models) resetMouseClick() {
	m.lastClickTime = time.Time{}
	m.lastClickID = ""
}

// Cursor returns the cursor for the dialog.
func (m *Models) Cursor() *tea.Cursor {
	return InputCursor(m.com.Styles, m.input.Cursor())
}

// SetModelType opens the list for another type of model.
func (m *Models) SetModelType(modelType ModelType) error {
	m.modelType = modelType
	return m.setProviderItems()
}

// modelTypeRadioView returns the radio view for model type selection, using
// the short labels when the full ones would not fit beside the title in width
// columns.
func (m *Models) modelTypeRadioView(width int) string {
	if m.modelType.strataLevel() != config.StrataOff {
		return m.com.Styles.Radio.Label.Render(m.modelType.String())
	}
	full := m.renderModelTypeRadio(ModelTypeLarge.String(), ModelTypeSmall.String(), ModelTypeWorker.String())
	if lipgloss.Width(full) <= width {
		return full
	}
	short := m.renderModelTypeRadio(i18n.T("Large"), i18n.T("Small"), ModelTypeWorker.String())
	if lipgloss.Width(short) <= width {
		return short
	}
	// With no room for the choice, at least the current type is named.
	t := m.com.Styles
	name := map[ModelType]string{ModelTypeLarge: i18n.T("Large"), ModelTypeSmall: i18n.T("Small"), ModelTypeWorker: i18n.T("Worker")}[m.modelType]
	return t.Radio.On.Padding(0, 1).Render() + t.Radio.Label.Render(name)
}

// renderModelTypeRadio renders one radio button for each of modelTypes.
func (m *Models) renderModelTypeRadio(labels ...string) string {
	t := m.com.Styles
	buttons := make([]string, len(labels))
	for i, label := range labels {
		radio := t.Radio.Off
		if modelTypes[i] == m.modelType {
			radio = t.Radio.On
		}
		buttons[i] = radio.Padding(0, 1).Render() + t.Radio.Label.Render(label)
	}
	return strings.Join(buttons, "  ")
}

// Draw implements [Dialog].
func (m *Models) Draw(scr uv.Screen, area uv.Rectangle) *tea.Cursor {
	t := m.com.Styles
	f := newPickerFrame(t, area, defaultModelsDialogMaxWidth, defaultDialogHeight, &m.input, &m.help, m)
	if m.isOnboarding {
		// Onboarding has no title or frame and sits below the logo.
		f.IsOnboarding = true
		f.height = max(0, area.Dy()-t.Dialog.View.GetVerticalBorderSize()-
			onboardingLogoHeight-onboardingTopGap(area.Dy()))
		f.AddPart(t.Dialog.PrimaryText.Render(i18n.T("To start, let's choose a provider and model.")))
	} else {
		f.Title = i18n.T("Switch Model")
		const titleGap = 1
		f.TitleInfo = m.modelTypeRadioView(f.innerWidth - t.Dialog.Title.GetHorizontalFrameSize() -
			lipgloss.Width(f.Title) - titleGap)
	}
	f.addInput()

	msg := i18n.T(emptyNoMatches)
	if !m.list.HasModels() {
		msg = i18n.T("No models available.")
	}
	f.addList(m.list, m.list.VisibleCount() == 0, msg, nil)

	cur := m.Cursor()
	view := f.Render()
	m.listArea = f.listArea(area, view)

	if m.isOnboarding {
		cur = adjustOnboardingInputCursor(t, cur)
		DrawOnboardingCursor(scr, area, view, cur)
	} else {
		DrawCenterCursor(scr, area, view, cur)
	}
	return cur
}

// ShortHelp returns the short help view.
func (m *Models) ShortHelp() []key.Binding {
	if m.isOnboarding {
		return dialogHelp(m.keyMap.Select, m.keyMap.Close, m.keyMap.UpDown)
	}
	edit := m.keyMap.Edit
	edit.SetEnabled(m.isSelectedConfigured())
	hide, hidden := m.keyMap.Hide, m.keyMap.Hidden
	opts := m.com.Config().Options
	hidden.SetEnabled(hidden.Enabled() && opts != nil && len(opts.HiddenModels) > 0)
	if item, ok := m.list.SelectedItem().(*ModelItem); ok && opts.HidesModel(string(item.prov.ID), item.model.ID) {
		hide.SetHelp("ctrl+x", i18n.T("show"))
	}
	if m.modelType.strataLevel() != config.StrataOff {
		return dialogHelp(m.keyMap.Select, m.keyMap.Close, m.keyMap.UpDown, edit, hide, hidden)
	}
	return dialogHelp(m.keyMap.Select, m.keyMap.Close, m.keyMap.UpDown, m.keyMap.Tab, edit, hide, hidden)
}

// FullHelp returns the full help view.
func (m *Models) FullHelp() [][]key.Binding {
	return [][]key.Binding{m.ShortHelp()}
}

func (m *Models) isSelectedConfigured() bool {
	selectedItem := m.list.SelectedItem()
	if selectedItem == nil {
		return false
	}
	modelItem, ok := selectedItem.(*ModelItem)
	if !ok {
		return false
	}
	providerID := string(modelItem.prov.ID)
	_, isConfigured := m.com.Config().Providers.Get(providerID)
	return isConfigured
}

// setProviderItems sets the provider items in the list.
func (m *Models) setProviderItems() error {
	if !m.isOnboarding {
		m.input.Placeholder = m.modelType.Placeholder()
	}

	t := m.com.Styles
	cfg := m.com.Config()

	var selectedItemID string
	selectedType := m.modelType.Config()
	currentModel := cfg.Models[selectedType]
	recentItems := cfg.RecentModels[selectedType]

	// Track providers already added to avoid duplicates
	addedProviders := make(map[string]bool)

	// A stale catalog must not keep this dialog from opening: it is the
	// only way for the user to choose a model.
	knownProviders, err := m.com.Workspace.KnownProviders()
	if err != nil {
		if len(knownProviders) == 0 {
			return fmt.Errorf("failed to get providers: %w", err)
		}
		slog.Warn("Listing the previously known providers", "error", err)
	}

	containsProviderFunc := func(id string) func(p catwalk.Provider) bool {
		return func(p catwalk.Provider) bool {
			return p.ID == catwalk.InferenceProvider(id)
		}
	}

	// itemsMap contains the keys of added model items.
	itemsMap := make(map[string]*ModelItem)
	groups := []ModelGroup{}
	for id, p := range cfg.Providers.Seq2() {
		if p.Disable {
			continue
		}

		// Check if this provider is not in the known providers list
		if !slices.ContainsFunc(knownProviders, containsProviderFunc(id)) {
			provider := p.ToProvider()

			// Add this unknown provider to the list. The badge means the
			// provider can serve a request now, so one that declares an
			// OAuth flow it has not completed reads as unconfigured: its
			// models are listed, and selecting one opens the sign-in.
			name := cmp.Or(p.Name, id)

			addedProviders[id] = true

			// Hide nameless config overrides only while an OAuth catalog is
			// waiting to load; otherwise fall back to the model ID so custom
			// providers whose models omit a display name still appear.
			var models []catwalk.Model
			for _, model := range p.Models {
				if model.ID == "" {
					continue
				}
				if model.Name == "" {
					if p.Catalog != nil && p.NeedsSignIn() {
						continue
					}
					model.Name = model.ID
				}
				models = append(models, model)
			}

			group := NewModelGroup(t, name, !p.NeedsSignIn())
			if len(models) == 0 && p.UsesOAuth() {
				// The catalog sits behind the login, which may also be
				// stale or have failed to list models. The empty model ID
				// marks the sign-in hand-off, as for ChatGPT and Grok.
				group.AppendItems(NewModelItem(t, provider, catwalk.Model{Name: i18n.T("Sign in to view the models")}, m.modelType, false))
			}
			for _, model := range models {
				item := NewModelItem(t, provider, model, m.modelType, false)
				group.AppendItems(item)
				itemsMap[item.ID()] = item
				if model.ID == currentModel.Model && string(provider.ID) == currentModel.Provider {
					selectedItemID = item.ID()
				}
			}
			if len(group.Items) > 0 {
				groups = append(groups, group)
			}
		}
	}

	// Now add known providers from the predefined list (excluding Hyper).
	for _, provider := range knownProviders {
		providerID := string(provider.ID)
		if providerID == "hyper" || addedProviders[providerID] {
			continue
		}

		providerConfig, providerConfigured := cfg.Providers.Get(providerID)
		if providerConfigured && providerConfig.Disable {
			continue
		}

		displayProvider := provider
		if providerConfigured {
			displayProvider.Name = cmp.Or(providerConfig.Name, displayProvider.Name)
			modelIndex := make(map[string]int, len(displayProvider.Models))
			for i, model := range displayProvider.Models {
				modelIndex[model.ID] = i
			}
			for _, model := range providerConfig.Models {
				if model.ID == "" {
					continue
				}
				if idx, ok := modelIndex[model.ID]; ok {
					if model.Name != "" {
						displayProvider.Models[idx].Name = model.Name
					}
					continue
				}
				model.Name = cmp.Or(model.Name, model.ID)
				displayProvider.Models = append(displayProvider.Models, model)
				modelIndex[model.ID] = len(displayProvider.Models) - 1
			}
		}

		name := cmp.Or(displayProvider.Name, providerID)

		// A ChatGPT or Grok login lists only its subscription's models; the
		// API catalog would 404. Until that list is fetched, show the catalog.
		if subscriptionModels, _ := providerConfig.SubscriptionModels(); subscriptionModels != nil {
			group := NewModelGroup(t, name, true)
			for _, model := range subscriptionModels {
				item := NewModelItem(t, provider, model, m.modelType, false)
				group.AppendItems(item)
				itemsMap[item.ID()] = item
				if model.ID == currentModel.Model && string(provider.ID) == currentModel.Provider {
					selectedItemID = item.ID()
				}
			}
			if len(group.Items) > 0 {
				groups = append(groups, group)
			}
			continue
		}

		group := NewModelGroup(t, name, providerConfigured)
		for _, model := range displayProvider.Models {
			item := NewModelItem(t, provider, model, m.modelType, false)
			group.AppendItems(item)
			itemsMap[item.ID()] = item
			if model.ID == currentModel.Model && string(provider.ID) == currentModel.Provider {
				selectedItemID = item.ID()
			}
		}

		groups = append(groups, group)
	}

	if len(recentItems) > 0 {
		recentGroup := NewModelGroup(t, i18n.T("Recently used"), false)

		// Unlisted models are skipped, not pruned, so one whose provider is
		// only briefly missing returns with it.
		for _, recent := range recentItems {
			key := modelKey(recent.Provider, recent.Model)
			item, ok := itemsMap[key]
			if !ok {
				continue
			}

			// Show provider for recent items
			item = NewModelItem(t, item.prov, item.model, m.modelType, true)
			item.showProvider = true

			recentGroup.AppendItems(item)
			if recent.Model == currentModel.Model && recent.Provider == currentModel.Provider {
				selectedItemID = item.ID()
			}
		}

		if len(recentGroup.Items) > 0 {
			groups = append([]ModelGroup{recentGroup}, groups...)
		}
	}

	// Set model groups in the list.
	m.list.SetGroups(m.withoutHidden(groups, currentModel)...)
	m.selectInitialModel(selectedItemID)

	return nil
}

func (m *Models) selectInitialModel(selectedItemID string) {
	if m.isOnboarding {
		// Onboarding offers a fresh choice: keep Hyper, the first provider,
		// and its first model visible even when startup derived a default
		// model from environment credentials.
		m.list.SelectFirst()
		m.list.ScrollToTop()
		return
	}
	if m.list.SetSelectedItem(selectedItemID) {
		m.list.ScrollToSelected()
		return
	}
	m.list.SelectFirst()
	m.list.ScrollToTop()
}

func modelKey(providerID, modelID string) string {
	if providerID == "" || modelID == "" {
		return ""
	}
	return providerID + ":" + modelID
}

// withoutHidden takes out the models the user hid, save for the one in use.
// While those are asked for they stay, and say what they are.
func (m *Models) withoutHidden(groups []ModelGroup, current config.SelectedModel) []ModelGroup {
	opts := m.com.Config().Options
	if opts == nil || len(opts.HiddenModels) == 0 {
		return groups
	}
	var out []ModelGroup
	for _, group := range groups {
		had := len(group.Items)
		group.Items = slices.DeleteFunc(group.Items, func(item *ModelItem) bool {
			provider := string(item.prov.ID)
			if !opts.HidesModel(provider, item.model.ID) {
				return false
			}
			if m.showHidden {
				item.model.Name += " (" + i18n.T("hidden") + ")"
				return false
			}
			return provider != current.Provider || item.model.ID != current.Model
		})
		if len(group.Items) > 0 || had == 0 {
			out = append(out, group)
		}
	}
	return out
}
