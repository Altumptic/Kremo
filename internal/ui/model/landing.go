package model

import (
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/ui/common"
	"github.com/Altumptic/Kremo/internal/ui/logo"
	"github.com/Altumptic/Kremo/internal/workspace"
)

// selectedLargeModel returns the currently selected large language model as
// memoized by the off-thread busy/agent probe (see workspace_cache.go), or
// nil when the agent isn't ready. It must never probe the workspace: it is
// called on every frame and AgentIsReady/AgentModel are synchronous HTTP
// round-trips in client/server mode.
func (m *UI) selectedLargeModel() *workspace.AgentModel {
	if m.agentReady {
		model := m.agentModel
		return &model
	}
	return nil
}

// welcomeMinWidth and welcomeMinHeight are the smallest main area that gets
// the mascot: beside it there must be room for the text, and below it for the
// padding, a spacer, the status columns and the gap above the editor.
const (
	welcomeMinWidth  = 64
	welcomeMinHeight = 1 + logo.KemchykHeight + 1 + landingSectionsMinHeight + 1
)

// welcome says who the agent is, in the language it is set to answer in, with
// the keys worth knowing first.
type welcome struct {
	greeting, text string
	hints          [][2]string
}

func welcomeText(lang config.Language) welcome {
	if lang == config.LanguageUkrainian {
		return welcome{"Привіт, я Кемчик", "Кажи, що зробити в цій теці.", [][2]string{{"ctrl+p", "команди"}, {"@", "файли"}, {"!", "термінал"}}}
	}
	return welcome{"Hi, I'm Kemchyk", "Tell me what needs doing in this folder.", [][2]string{{"ctrl+p", "commands"}, {"@", "files"}, {"!", "shell"}}}
}

// welcomeView draws the mascot with the greeting, the working directory and
// the model beside it.
func (m *UI) welcomeView(width int) string {
	t := m.com.Styles
	const gap = 4
	textWidth := width - logo.KemchykWidth - gap

	var lang config.Language
	if cfg := m.com.Config(); cfg != nil {
		lang = cfg.Options.GetLanguage()
	}
	w := welcomeText(lang)
	hints := make([]string, 0, len(w.hints))
	for _, h := range w.hints {
		hints = append(hints, t.Welcome.Key.Render(h[0])+" "+t.Welcome.Hint.Render(h[1]))
	}

	text := lipgloss.JoinVertical(
		lipgloss.Left,
		t.Welcome.Greeting.Render(w.greeting),
		t.Welcome.Text.Render(w.text),
		"",
		common.PrettyPathInline(t, m.com.Workspace.WorkingDir(), m.gitBranchLabel(), textWidth),
		m.modelInfo(textWidth),
		"",
		strings.Join(hints, "   "),
	)
	ghost := logo.Kemchyk(logo.KemchykOpts{
		Light:  t.Welcome.GhostLight,
		Body:   t.Welcome.GhostBody,
		Shade:  t.Welcome.GhostShade,
		Thread: t.Welcome.GhostThread,
	})
	return lipgloss.JoinHorizontal(lipgloss.Center, ghost, strings.Repeat(" ", gap), text)
}

// landingView renders the landing page view showing the current working
// directory, model information, and LSP/MCP status in a two-column layout.
func (m *UI) landingView() string {
	t := m.com.Styles
	width := m.layout.main.Dx()
	cwd := common.PrettyPathInline(t, m.com.Workspace.WorkingDir(), m.gitBranchLabel(), width)
	model := m.modelInfo(width)

	if short, ok := m.shortLandingView(cwd, model); ok {
		return short
	}

	infoSection := lipgloss.JoinVertical(lipgloss.Left, cwd, "", model)
	if width >= welcomeMinWidth && m.layout.main.Dy() >= welcomeMinHeight {
		infoSection = m.welcomeView(width)
	}

	// The columns get whatever the page frame (top padding, info section,
	// spacer) leaves over, and are left out when that is too little to
	// show a row.
	pageHeight := m.layout.main.Dy() - 1
	page := infoSection
	if content := m.landingSections(width, pageHeight-1-lipgloss.Height(infoSection)-1); content != "" {
		page = lipgloss.JoinVertical(lipgloss.Left, infoSection, "", content)
	}

	return lipgloss.NewStyle().
		Width(width).
		Height(pageHeight).
		MaxHeight(max(1, pageHeight)).
		PaddingTop(1).
		Render(page)
}

// landingSections renders the LSP, MCP, skills and channels columns in
// height rows, or nothing when height cannot fit a heading, its blank
// line and one item.
func (m *UI) landingSections(width, height int) string {
	// Rows left for list items once each column's heading and blank line
	// are spent. Overshooting this clips the "and N more" hint off the
	// bottom.
	sectionHeight := height - 2
	if sectionHeight < 1 {
		return ""
	}

	// Channels are experimental and opt-in, so their column only appears
	// once a server is opted in; otherwise the other columns keep their
	// full width.
	channels := m.channelStatusItems()
	columns := 3
	if len(channels) > 0 {
		columns = 4
	}
	mcpLspSectionWidth := min(30, (width-(columns-1))/columns)

	lspSection := m.lspInfo(mcpLspSectionWidth, sectionHeight, false)
	mcpSection := m.mcpInfo(mcpLspSectionWidth, sectionHeight, false)
	skillsSection := m.skillsInfo(mcpLspSectionWidth, sectionHeight, false)
	sections := []string{lspSection, " ", mcpSection, " ", skillsSection}
	if len(channels) > 0 {
		sections = append(sections, " ", m.channelsInfo(channels, mcpLspSectionWidth, sectionHeight, false))
	}
	return lipgloss.JoinHorizontal(lipgloss.Left, sections...)
}

// landingFullHeight is the main-area height the full landing layout
// needs: padding, cwd, blank, model info, blank, status columns and the
// gap above the editor.
func landingFullHeight(modelRows int) int {
	return 1 + 1 + 1 + modelRows + 1 + landingSectionsMinHeight + 1
}

// landingSectionsMinHeight is the height the status columns need to
// show anything useful: a title, a blank row and one item.
const landingSectionsMinHeight = 3

// shortLandingView renders the landing page when the main area is too
// short for its full layout, and reports whether it did. The padding
// rows go first, then the status columns, then the model info; the
// working directory stays longest. Spacers return only when there is
// room left for them.
func (m *UI) shortLandingView(cwd, model string) (string, bool) {
	height := m.layout.main.Dy()
	modelRows := lipgloss.Height(model)
	if height >= landingFullHeight(modelRows) {
		return "", false
	}
	width := m.layout.main.Dx()
	budget := height
	var parts []string
	if budget >= 1 {
		parts = append(parts, cwd)
		budget--
	}
	if budget >= modelRows {
		if budget > modelRows {
			parts = append(parts, "")
			budget--
		}
		parts = append(parts, model)
		budget -= modelRows
		if budget >= landingSectionsMinHeight {
			if budget > landingSectionsMinHeight {
				parts = append(parts, "")
				budget--
			}
			parts = append(parts, m.landingSections(width, budget))
			budget = 0
		}
	}
	style := lipgloss.NewStyle().Width(width).MaxHeight(max(0, height))
	if budget > 0 {
		style = style.PaddingTop(1)
	}
	return style.Render(lipgloss.JoinVertical(lipgloss.Left, parts...)), true
}
