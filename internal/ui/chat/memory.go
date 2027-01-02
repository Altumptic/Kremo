package chat

import (
	"encoding/json"

	"github.com/Altumptic/Kremo/internal/agent/tools"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/message"
	"github.com/Altumptic/Kremo/internal/ui/styles"
)

// MemoryToolRenderContext renders what Kemchyk noted or forgot, on one line.
type MemoryToolRenderContext struct{}

// NewMemoryToolMessageItem creates an item for a call of the memory tool.
func NewMemoryToolMessageItem(sty *styles.Styles, toolCall message.ToolCall, result *message.ToolResult, canceled bool) ToolMessageItem {
	return newBaseToolMessageItem(sty, toolCall, result, &MemoryToolRenderContext{}, canceled)
}

// RenderTool implements the [ToolRenderer] interface.
func (m *MemoryToolRenderContext) RenderTool(sty *styles.Styles, width int, opts *ToolRenderOpts) string {
	cappedWidth := cappedMessageWidth(width)
	if opts.IsStreamingInput() {
		return pendingTool(sty, i18n.T("Memory"), opts.Anim, opts.Compact)
	}
	var params tools.MemoryParams
	if err := json.Unmarshal([]byte(opts.ToolCall.Input), &params); err != nil {
		return toolErrorContent(sty, &message.ToolResult{Content: i18n.T("Invalid parameters")}, cappedWidth)
	}
	name := i18n.T("Memory")
	if params.Action == "forget" {
		name = i18n.T("Forget")
	}
	header := toolHeader(sty, opts.Status, name, cappedWidth, opts, params.Note)
	if opts.Compact {
		return header
	}
	if block, ok := toolStateBlock(sty, opts, cappedWidth, header); ok {
		return block
	}
	return header
}
