package dialog

import (
	"charm.land/bubbles/v2/help"
	"charm.land/bubbles/v2/key"
	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/Altumptic/Iskro/internal/ui/common"
	"github.com/Altumptic/Iskro/internal/ui/list"
	"github.com/Altumptic/Iskro/internal/ui/styles"
	uv "github.com/charmbracelet/ultraviolet"
	"slices"
)

const (
	optionPickerMaxWidth  = 50
	optionPickerMaxHeight = 12
)

// PickerOption is one choice in an [OptionPicker].
type PickerOption struct {
	ID          string
	Title       string
	Description string
}

// OptionPicker is a dialog for choosing one of a few fixed options, each with
// a description shown under the list.
type OptionPicker struct {
	com     *common.Common
	id      string
	title   string
	options []PickerOption
	current string
	pick    func(id string) Action
	help    help.Model
	list    *list.FilterableList
	input   textinput.Model

	keyMap struct {
		Select   key.Binding
		Next     key.Binding
		Previous key.Binding
		UpDown   key.Binding
		Close    key.Binding
	}
}

// optionItem is one row of an [OptionPicker].
type optionItem struct {
	pickerRow
	option    PickerOption
	isCurrent bool
	t         *styles.Styles
}

var (
	_ Dialog   = (*OptionPicker)(nil)
	_ ListItem = (*optionItem)(nil)
)

// newOptionPicker creates a picker with the current option selected. pick
// turns the chosen option into the dialog's action.
func newOptionPicker(com *common.Common, id, title string, options []PickerOption, current string, pick func(id string) Action) *OptionPicker {
	options = slices.Clone(options)
	for i, o := range options {
		options[i].Title, options[i].Description = i18n.T(o.Title), i18n.T(o.Description)
	}
	p := &OptionPicker{com: com, id: id, title: title, options: options, current: current, pick: pick}

	h := help.New()
	h.Styles = com.Styles.DialogHelpStyles()
	p.help = h

	p.list = list.NewFilterableList()
	p.list.Focus()

	p.input = textinput.New()
	p.input.SetVirtualCursor(false)
	p.input.Placeholder = i18n.T("Type to filter")
	p.input.SetStyles(com.Styles.TextInput)
	p.input.Focus()

	p.keyMap.Select = key.NewBinding(
		key.WithKeys("enter", "ctrl+y"),
		key.WithHelp("enter", i18n.T("confirm")),
	)
	p.keyMap.Next = key.NewBinding(
		key.WithKeys("down", "ctrl+n"),
		key.WithHelp("↓", i18n.T("next item")),
	)
	p.keyMap.Previous = key.NewBinding(
		key.WithKeys("up", "ctrl+p"),
		key.WithHelp("↑", i18n.T("previous item")),
	)
	p.keyMap.UpDown = upDownKey("choose")
	p.keyMap.Close = CloseKey()

	p.setItems()
	return p
}

// ID implements Dialog.
func (p *OptionPicker) ID() string {
	return p.id
}

// HandleMsg implements [Dialog].
func (p *OptionPicker) HandleMsg(msg tea.Msg) Action {
	switch msg := msg.(type) {
	case tea.KeyPressMsg:
		switch {
		case key.Matches(msg, p.keyMap.Close):
			return ActionClose{}
		case key.Matches(msg, p.keyMap.Previous):
			p.list.Focus()
			if p.list.IsSelectedFirst() {
				p.list.SelectLast()
				p.list.ScrollToBottom()
				break
			}
			p.list.SelectPrev()
			p.list.ScrollToSelected()
		case key.Matches(msg, p.keyMap.Next):
			p.list.Focus()
			if p.list.IsSelectedLast() {
				p.list.SelectFirst()
				p.list.ScrollToTop()
				break
			}
			p.list.SelectNext()
			p.list.ScrollToSelected()
		case key.Matches(msg, p.keyMap.Select):
			selectedItem := p.list.SelectedItem()
			if selectedItem == nil {
				break
			}
			item, ok := selectedItem.(*optionItem)
			if !ok {
				break
			}
			return p.pick(item.option.ID)
		default:
			prevValue := p.input.Value()
			var cmd tea.Cmd
			p.input, cmd = p.input.Update(msg)
			value := p.input.Value()
			if value != prevValue {
				p.list.SetFilter(value)
				p.list.ScrollToTop()
				p.list.SetSelected(0)
			}

			return ActionCmd{cmd}
		}
	}
	return nil
}

// Cursor returns the cursor position relative to the dialog.
func (p *OptionPicker) Cursor() *tea.Cursor {
	return InputCursor(p.com.Styles, p.input.Cursor())
}

// Draw implements [Dialog].
func (p *OptionPicker) Draw(scr uv.Screen, area uv.Rectangle) *tea.Cursor {
	t := p.com.Styles
	f := newPickerFrame(t, area, optionPickerMaxWidth, optionPickerMaxHeight, &p.input, &p.help, p)
	// Reserve the tallest description so moving between options doesn't resize the dialog.
	descHeight := p.descriptionHeight(f.innerWidth)
	f.fitHeight(area, optionPickerMaxHeight+descHeight)
	f.Title = p.title
	f.addInput()

	var descView string
	bodyHeight := f.height - f.ChromeHeight() - t.Dialog.List.GetVerticalFrameSize()
	if descHeight > 0 {
		// The list keeps at least one row: on a short screen the
		// description is cut to the rows left, ending in an ellipsis,
		// and left out once not even one line fits.
		const descMargin = 1
		lines := min(descHeight, bodyHeight-1-descMargin)
		if lines >= 1 {
			st := p.descriptionStyle(f.innerWidth)
			desc := clampDialogLines(st.Render(p.selectedDescription()), lines)
			descView = lipgloss.NewStyle().Height(lines).MarginBottom(descMargin).Render(desc)
			bodyHeight -= lipgloss.Height(descView)
		}
	}
	// Size the list to its options so no blank rows pile up before the help line.
	p.list.SetSize(f.innerWidth, min(max(0, bodyHeight), len(p.list.Items())))

	visibleCount := len(p.list.FilteredItems())
	if p.list.Height() >= visibleCount {
		p.list.ScrollToTop()
	} else {
		p.list.ScrollToSelected()
	}
	if p.list.Height() > 0 {
		f.AddPart(t.Dialog.List.Height(p.list.Height()).Render(p.list.Render()))
	}
	f.AddPart(descView)
	view := f.Render()

	cur := p.Cursor()
	DrawCenterCursor(scr, area, view, cur)
	return cur
}

// descriptionStyle is the subtle, wrapped style of the highlighted
// option's description, inset to line up with the list items.
func (p *OptionPicker) descriptionStyle(width int) lipgloss.Style {
	return p.com.Styles.Dialog.ListItem.InfoBlurred.Padding(0, 1).Width(max(0, width))
}

// descriptionHeight returns the rows of the tallest option
// description wrapped at width.
func (p *OptionPicker) descriptionHeight(width int) int {
	st := p.descriptionStyle(width)
	h := 0
	for _, option := range p.options {
		h = max(h, lipgloss.Height(st.Render(option.Description)))
	}
	return h
}

// selectedDescription returns the description of the highlighted
// option, or "" when nothing matches the filter.
func (p *OptionPicker) selectedDescription() string {
	if item, ok := p.list.SelectedItem().(*optionItem); ok {
		return item.option.Description
	}
	return ""
}

// ShortHelp implements [help.KeyMap].
func (p *OptionPicker) ShortHelp() []key.Binding {
	return dialogHelp(p.keyMap.Select, p.keyMap.Close, p.keyMap.UpDown)
}

// FullHelp implements [help.KeyMap].
func (p *OptionPicker) FullHelp() [][]key.Binding {
	m := [][]key.Binding{}
	slice := []key.Binding{
		p.keyMap.Select,
		p.keyMap.Next,
		p.keyMap.Previous,
		p.keyMap.Close,
	}
	for i := 0; i < len(slice); i += 4 {
		end := min(i+4, len(slice))
		m = append(m, slice[i:end])
	}
	return m
}

func (p *OptionPicker) setItems() {
	items := make([]list.FilterableItem, 0, len(p.options))
	selectedIndex := 0
	for i, option := range p.options {
		if option.ID == p.current {
			selectedIndex = i
		}
		items = append(items, &optionItem{
			pickerRow: newPickerRow(),
			option:    option,
			isCurrent: option.ID == p.current,
			t:         p.com.Styles,
		})
	}

	p.list.SetItems(items...)
	p.list.SetSelected(selectedIndex)
	p.list.ScrollToSelected()
}

// Filter returns the filter value for the option.
func (o *optionItem) Filter() string {
	return o.option.Title
}

// ID returns the unique identifier of the option.
func (o *optionItem) ID() string {
	return o.option.ID
}

// Render returns the string representation of the option.
func (o *optionItem) Render(width int) string {
	info := ""
	if o.isCurrent {
		info = i18n.T("current")
	}
	return o.render(defaultListItemStyles(o.t), o.option.Title, info, width)
}
