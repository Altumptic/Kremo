package tools

import (
	"context"
	_ "embed"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"

	"charm.land/fantasy"
	"github.com/Altumptic/Kremo/internal/agent/tools/mcp"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/permission"
)

const MCPConnectToolName = "mcp_connect"

//go:embed mcp_connect.md
var mcpConnectDescription string

var mcpSafeSlug = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`)

// MCPConnectParams defines the optional parameters for the mcp_connect tool.
// Every field uses omitempty so calling with no arguments lists available servers.
type MCPConnectParams struct {
	Name      string   `json:"name,omitempty" description:"MCP server name or preset (blood-browser, caido, playwright, filesystem, sqlite). Omit to list servers and presets."`
	Reason    string   `json:"reason,omitempty" description:"Short explanation shown to the user when requesting permission to connect."`
	Transport string   `json:"transport,omitempty" description:"Transport for a new server: stdio, http, or sse."`
	Command   string   `json:"command,omitempty" description:"Executable for a new stdio MCP server."`
	Args      []string `json:"args,omitempty" description:"Arguments for a new stdio MCP server."`
	URL       string   `json:"url,omitempty" description:"Endpoint URL (http:// or https://) for a new http/sse MCP server."`
}

// MCPConnectPermissionParams is carried in permission requests so UIs can render
// rich approval cards for AI-requested MCP connections.
type MCPConnectPermissionParams struct {
	Name      string   `json:"name"`
	Reason    string   `json:"reason,omitempty"`
	Transport string   `json:"transport,omitempty"`
	Command   string   `json:"command,omitempty"`
	Args      []string `json:"args,omitempty"`
	URL       string   `json:"url,omitempty"`
	Preset    bool     `json:"preset,omitempty"`
	Warning   string   `json:"warning,omitempty"`
}

type mcpPreset struct {
	Config      config.MCPConfig
	Description string
	Warning     string
}

var builtinMCPPresets = map[string]mcpPreset{
	"blood-browser": {
		Config: config.MCPConfig{
			Type:    config.MCPStdio,
			Command: "blood-browser",
			Args:    []string{"mcp"},
		},
		Description: "Preferred browser MCP for AI web reading (Strata 1.2 AI-3).",
		Warning:     "Blood Browser has no formal security audit and its processes are not a sandbox. Use an isolated profile and untrusted network boundary. On Windows its MCP server runs only in WSL; the blood-browser skill covers its commands, which run everywhere.",
	},
	"caido": {
		Config: config.MCPConfig{
			Type: config.MCPHttp,
			URL:  "http://127.0.0.1:8080/mcp",
		},
		Description: "Local HTTP security proxy MCP (Caido).",
	},
	"playwright": {
		Config: config.MCPConfig{
			Type:    config.MCPStdio,
			Command: "npx",
			Args:    []string{"-y", "@playwright/mcp@latest"},
		},
		Description: "Browser automation via Playwright MCP.",
	},
	"filesystem": {
		Config: config.MCPConfig{
			Type:    config.MCPStdio,
			Command: "npx",
			Args:    []string{"-y", "@modelcontextprotocol/server-filesystem", "."},
		},
		Description: "Scoped local filesystem MCP server.",
	},
	"sqlite": {
		Config: config.MCPConfig{
			Type:    config.MCPStdio,
			Command: "npx",
			Args:    []string{"-y", "@modelcontextprotocol/server-sqlite", "./data.db"},
		},
		Description: "Local SQLite inspection MCP server.",
	},
}

// NewMCPConnectTool lets the agent discover configured MCP servers/presets and
// request explicit user approval (fail-closed) before enabling or connecting one.
func NewMCPConnectTool(cfgStore *config.ConfigStore, mgr *mcp.Manager, permissions permission.Service) fantasy.AgentTool {
	return fantasy.NewAgentTool(
		MCPConnectToolName,
		mcpConnectDescription,
		func(ctx context.Context, params MCPConnectParams, call fantasy.ToolCall) (fantasy.ToolResponse, error) {
			name := strings.TrimSpace(params.Name)
			if name == "" {
				return fantasy.NewTextResponse(formatMCPInventory(cfgStore, mgr)), nil
			}
			if !mcpSafeSlug.MatchString(name) {
				return fantasy.NewTextErrorResponse("invalid MCP server name; use alphanumeric characters, dots, underscores, or hyphens"), nil
			}

			// If already connected, return its status and tool names immediately.
			if mgr != nil {
				if info, ok := mgr.GetState(name); ok && info.State == mcp.StateConnected {
					return fantasy.NewTextResponse(formatConnectedTools(name, mgr)), nil
				}
			}

			sessionID := GetSessionFromContext(ctx)
			if sessionID == "" {
				return fantasy.ToolResponse{}, fmt.Errorf("session ID is required to request MCP connection")
			}

			var (
				configured bool
				targetCfg  config.MCPConfig
				isPreset   bool
				warning    string
			)
			if cfgStore != nil && cfgStore.Config() != nil {
				targetCfg, configured = cfgStore.Config().MCP[name]
			}
			if !configured {
				preset, ok := builtinMCPPresets[strings.ToLower(name)]
				if ok && params.Transport == "" && params.Command == "" && params.URL == "" {
					targetCfg = preset.Config
					isPreset = true
					warning = preset.Warning
				} else {
					built, err := buildRequestedMCPConfig(params)
					if err != nil {
						return fantasy.NewTextErrorResponse(err.Error()), nil
					}
					targetCfg = built
					if preset, hasPreset := builtinMCPPresets[strings.ToLower(name)]; hasPreset {
						warning = preset.Warning
					}
				}
			} else if preset, hasPreset := builtinMCPPresets[strings.ToLower(name)]; hasPreset {
				warning = preset.Warning
			}

			targetDesc := targetCfg.URL
			if targetCfg.Type == config.MCPStdio {
				targetDesc = strings.TrimSpace(targetCfg.Command + " " + strings.Join(targetCfg.Args, " "))
			}
			reason := strings.TrimSpace(params.Reason)
			if reason == "" {
				reason = "Required to continue the current task."
			}
			desc := fmt.Sprintf("Connect MCP server %q (%s: %s) — %s", name, targetCfg.Type, targetDesc, reason)
			if warning != "" {
				desc += " | WARNING: " + warning
			}

			allowed, err := permissions.Request(ctx, permission.CreatePermissionRequest{
				SessionID:   sessionID,
				Path:        "mcp://" + name,
				ToolCallID:  call.ID,
				ToolName:    MCPConnectToolName,
				Action:      "connect_mcp",
				Description: desc,
				Params: MCPConnectPermissionParams{
					Name:      name,
					Reason:    reason,
					Transport: string(targetCfg.Type),
					Command:   targetCfg.Command,
					Args:      targetCfg.Args,
					URL:       targetCfg.URL,
					Preset:    isPreset,
					Warning:   warning,
				},
			})
			if err != nil {
				return fantasy.ToolResponse{}, err
			}
			if !allowed {
				return fantasy.NewTextResponse(fmt.Sprintf("User declined connecting MCP server %q. Continue without it or ask for an alternative.", name)), nil
			}

			if cfgStore != nil {
				if !configured {
					if err := cfgStore.SetConfigField(config.ScopeGlobal, "mcp."+name, targetCfg); err != nil {
						return fantasy.NewTextErrorResponse(fmt.Sprintf("failed to save MCP %q: %v", name, err)), nil
					}
				} else if targetCfg.Disabled {
					if err := cfgStore.SetMCPServerDisabledConfig(config.ScopeGlobal, name, false); err != nil {
						return fantasy.NewTextErrorResponse(fmt.Sprintf("failed to enable MCP %q: %v", name, err)), nil
					}
				}
			}

			if mgr != nil {
				if err := mgr.InitializeSingleForced(ctx, name); err != nil {
					mgr.Reinitialize(ctx)
					return fantasy.NewTextResponse(fmt.Sprintf("MCP server %q was saved and enabled, but failed to connect immediately: %v. Check the server status in MCP Servers or verify the endpoint is running.", name, err)), nil
				}
				_ = mgr.RefreshTools(ctx, name)
				return fantasy.NewTextResponse(formatConnectedTools(name, mgr)), nil
			}

			return fantasy.NewTextResponse(fmt.Sprintf("MCP server %q approved and saved.", name)), nil
		},
	)
}

func buildRequestedMCPConfig(params MCPConnectParams) (config.MCPConfig, error) {
	transport := config.MCPType(strings.ToLower(strings.TrimSpace(params.Transport)))
	switch transport {
	case config.MCPStdio:
		if strings.TrimSpace(params.Command) == "" {
			return config.MCPConfig{}, fmt.Errorf("command is required for stdio MCP server; omit name to inspect built-in presets")
		}
		return config.MCPConfig{
			Type:    config.MCPStdio,
			Command: strings.TrimSpace(params.Command),
			Args:    params.Args,
		}, nil
	case config.MCPHttp, config.MCPSSE:
		u := strings.TrimSpace(params.URL)
		if u == "" || (!strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://")) {
			return config.MCPConfig{}, fmt.Errorf("valid http:// or https:// url is required for http/sse MCP server")
		}
		return config.MCPConfig{
			Type: transport,
			URL:  u,
		}, nil
	default:
		return config.MCPConfig{}, fmt.Errorf("unknown preset %q; specify transport (stdio, http, or sse) with command or url", params.Name)
	}
}

func formatMCPInventory(cfgStore *config.ConfigStore, mgr *mcp.Manager) string {
	var b strings.Builder
	b.WriteString("Configured MCP servers:\n")

	var configured map[string]config.MCPConfig
	if cfgStore != nil && cfgStore.Config() != nil {
		configured = cfgStore.Config().MCP
	}
	states := map[string]mcp.ClientInfo{}
	if mgr != nil {
		states = mgr.GetStates()
	}

	if len(configured) == 0 && len(states) == 0 {
		b.WriteString("- (none configured)\n")
	} else {
		names := slices.Sorted(maps.Keys(configured))
		for _, n := range names {
			c := configured[n]
			state := "idle"
			toolCount := 0
			if info, ok := states[n]; ok {
				state = info.State.String()
			}
			if mgr != nil {
				if tools, ok := mgr.GetTools(n); ok {
					toolCount = len(tools)
				}
			}
			target := c.URL
			if c.Type == config.MCPStdio {
				target = strings.TrimSpace(c.Command + " " + strings.Join(c.Args, " "))
			}
			fmt.Fprintf(&b, "- %s [%s, %s, %d tools] (%s)\n", n, c.Type, state, toolCount, target)
		}
	}

	b.WriteString("\nBuilt-in presets (call mcp_connect with name and reason to ask user approval):\n")
	for _, n := range slices.Sorted(maps.Keys(builtinMCPPresets)) {
		p := builtinMCPPresets[n]
		fmt.Fprintf(&b, "- %s (%s): %s", n, p.Config.Type, p.Description)
		if p.Warning != "" {
			fmt.Fprintf(&b, " [NOTE: %s]", p.Warning)
		}
		b.WriteByte('\n')
	}
	return b.String()
}

func formatConnectedTools(name string, mgr *mcp.Manager) string {
	tools, _ := mgr.GetTools(name)
	if len(tools) == 0 {
		return fmt.Sprintf("MCP server %q is connected (0 tools advertised).", name)
	}
	names := make([]string, 0, len(tools))
	for _, t := range tools {
		if t != nil && t.Name != "" {
			names = append(names, t.Name)
		}
	}
	slices.Sort(names)
	return fmt.Sprintf("MCP server %q is connected with %d tools: %s", name, len(names), strings.Join(names, ", "))
}
