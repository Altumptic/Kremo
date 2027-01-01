package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"os"
	"slices"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/Altumptic/Kremo/internal/brand"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/mcpregistry"
	"github.com/Altumptic/Kremo/internal/stringext"
	"github.com/charmbracelet/x/term"
	"github.com/spf13/cobra"
)

// newMCPRegistry is indirected so a test can point the commands at a local
// server.
var newMCPRegistry = mcpregistry.Default

var mcpCmd = &cobra.Command{
	Use:   "mcp",
	Short: "Connect MCP servers",
	Long: `Connect MCP servers, which give Kemchyk extra tools.

A server comes from the list of recommended ones, from the official MCP registry,
or from a command or address of your own. One that runs on this computer has
the same rights as you, so connect only those you trust.`,
	Example: `
# See what is connected
kremo mcp list

# Find a server
kremo mcp search github

# Connect a recommended one, or one from the registry by its full name
kremo mcp add context7
kremo mcp add io.github.example/weather --set API_KEY=...

# Connect a server of your own
kremo mcp add notes --url https://example.com/mcp
kremo mcp add files -- npx -y @modelcontextprotocol/server-filesystem .

# Disconnect a server
kremo mcp remove files`,
}

var (
	mcpURL    string
	mcpValues map[string]string
	mcpJSON   bool
)

var mcpListCmd = &cobra.Command{
	Use:     "list",
	Aliases: []string{"ls"},
	Short:   "List connected MCP servers",
	Args:    cobra.NoArgs,
	RunE:    runMCPList,
}

var mcpSearchCmd = &cobra.Command{
	Use:   "search [name]",
	Short: "Find an MCP server to connect",
	Long: `Search the recommended servers and the official MCP registry by name.
Without a name, list the recommended servers.`,
	Args: cobra.ArbitraryArgs,
	RunE: runMCPSearch,
}

var mcpAddCmd = &cobra.Command{
	Use:   "add <name> [--url address | -- command args...]",
	Short: "Connect an MCP server",
	Long: `Connect an MCP server for every project.

A name alone means a recommended server or the full name of one in the registry. An
address or a command connects a server of your own under that name.`,
	Args: cobra.MinimumNArgs(1),
	RunE: runMCPAdd,
}

var mcpRemoveCmd = &cobra.Command{
	Use:     "remove <name>",
	Aliases: []string{"rm"},
	Short:   "Disconnect an MCP server",
	Args:    cobra.ExactArgs(1),
	RunE:    runMCPRemove,
}

func init() {
	mcpAddCmd.Flags().StringVar(&mcpURL, "url", "", "address of a hosted server")
	mcpAddCmd.Flags().StringToStringVar(&mcpValues, "set", nil, "value the server asks for, as NAME=value")
	mcpSearchCmd.Flags().BoolVar(&mcpJSON, "json", false, "output in JSON format")
	mcpCmd.AddCommand(mcpListCmd, mcpSearchCmd, mcpAddCmd, mcpRemoveCmd)
	rootCmd.AddCommand(mcpCmd)
}

// mcpRow prints one line of a list, its name in the brand's color.
func mcpRow(out io.Writer, width int, name, text string) {
	name = stringext.Printable(name)
	pad := strings.Repeat(" ", max(width-lipgloss.Width(name), 0))
	if term.IsTerminal(os.Stdout.Fd()) {
		name = lipgloss.NewStyle().Foreground(brand.Red).Render(name)
	}
	fmt.Fprintf(out, "%s%s  %s\n", name, pad, stringext.Printable(text))
}

func runMCPList(cmd *cobra.Command, _ []string) error {
	store, err := loadLocalConfig(cmd)
	if err != nil {
		return err
	}
	out := stringext.PrintableStyledWriter(cmd.OutOrStdout())
	servers := store.Config().MCP
	if len(servers) == 0 {
		fmt.Fprintln(out, i18n.T("No MCP servers are connected."))
		fmt.Fprintln(out, i18n.T("Try: kremo mcp search"))
		return nil
	}
	names := slices.Sorted(maps.Keys(servers))
	width := lipgloss.Width(slices.MaxFunc(names, func(a, b string) int { return lipgloss.Width(a) - lipgloss.Width(b) }))
	for _, name := range names {
		m := servers[name]
		text := m.URL
		if m.Type == config.MCPStdio || text == "" {
			text = strings.TrimSpace(m.Command + " " + strings.Join(m.Args, " "))
		}
		switch {
		case m.Disabled:
			text += " (" + i18n.T("disabled") + ")"
		case m.OAuth && m.OAuthToken == nil:
			text += " (" + i18n.T("sign in when Kremo opens") + ")"
		}
		mcpRow(out, width, name, text)
	}
	return nil
}

func runMCPSearch(cmd *cobra.Command, args []string) error {
	query := strings.Join(args, " ")
	found := mcpregistry.Featured(query)
	// Without the registry the recommended servers are still worth showing.
	var failed error
	if query != "" {
		page, err := newMCPRegistry().Search(cmd.Context(), query, "")
		if err != nil && (mcpJSON || len(found) == 0) {
			return err
		}
		failed = err
		found = append(found, page.Servers...)
	}
	if mcpJSON {
		enc := json.NewEncoder(cmd.OutOrStdout())
		enc.SetEscapeHTML(false)
		return enc.Encode(found)
	}
	out := stringext.PrintableStyledWriter(cmd.OutOrStdout())
	if len(found) == 0 {
		fmt.Fprintln(out, i18n.T("No MCP server by that name."))
		return nil
	}
	const most = 30
	for _, s := range found[:min(len(found), most)] {
		name := s.ID
		if s.Featured {
			name = s.Name
		}
		mcpRow(out, 34, name, i18n.T(s.Description))
	}
	fmt.Fprintf(out, "\n%s\n", i18n.T("Connect one: kremo mcp add <name>"))
	return failed
}

// findMCP looks a name up among the proven servers and in the registry.
func findMCP(cmd *cobra.Command, name string) (mcpregistry.Server, error) {
	if s, ok := mcpregistry.Find(name); ok {
		return s, nil
	}
	if strings.Contains(name, "/") {
		page, err := newMCPRegistry().Search(cmd.Context(), name, "")
		if err != nil {
			return mcpregistry.Server{}, err
		}
		for _, s := range page.Servers {
			if strings.EqualFold(s.ID, name) {
				return s, nil
			}
		}
	}
	return mcpregistry.Server{}, fmt.Errorf("no MCP server named %s: find one with kremo mcp search, or give --url or a command", name)
}

func runMCPAdd(cmd *cobra.Command, args []string) error {
	name, command := args[0], args[1:]
	var cfg config.MCPConfig
	switch {
	case mcpURL != "" && len(command) > 0:
		return errors.New("give either --url or a command, not both")
	case mcpURL != "":
		if !strings.HasPrefix(mcpURL, "http://") && !strings.HasPrefix(mcpURL, "https://") {
			return errors.New("the address must start with http:// or https://")
		}
		cfg = config.MCPConfig{Type: config.MCPHttp, URL: config.EscapeValue(mcpURL)}
	case len(command) > 0:
		cfg = config.MCPConfig{Type: config.MCPStdio, Command: command[0]}
		for _, a := range command[1:] {
			cfg.Args = append(cfg.Args, config.EscapeValue(a))
		}
	default:
		s, err := findMCP(cmd, name)
		if err != nil {
			return err
		}
		for _, in := range s.Inputs {
			if in.Required && in.Default == "" && mcpValues[in.Key] == "" {
				return fmt.Errorf("%s needs a value: kremo mcp add %s --set %s=...", s.Title, name, in.Key)
			}
		}
		if cfg, err = s.Fill(mcpValues); err != nil {
			return err
		}
		cfg.OAuth, name = s.SignIn, s.Name
	}
	if !mcpServerName(name) {
		return fmt.Errorf("invalid MCP server name %q: use letters, digits, _ and -", name)
	}
	if cfg.Type == config.MCPStdio && mcpregistry.Downloads(cfg.Command) {
		cfg.Timeout = mcpregistry.SlowStart
	}
	if cfg.Type == config.MCPHttp && !cfg.OAuth && len(cfg.Headers) == 0 {
		address := mcpURL
		if address == "" {
			address = cfg.URL
		}
		cfg.OAuth = mcpregistry.NeedsSignIn(cmd.Context(), http.DefaultClient, address)
	}
	store, err := loadLocalConfig(cmd)
	if err != nil {
		return err
	}
	if _, taken := store.Config().MCP[name]; taken {
		return fmt.Errorf("an MCP server named %s is already connected: remove it first with kremo mcp remove %s", name, name)
	}
	if err := store.SetConfigField(config.ScopeGlobal, "mcp."+name, cfg); err != nil {
		return err
	}
	fmt.Fprintf(cmd.OutOrStdout(), i18n.T("Connected %s.\n"), name)
	if cfg.OAuth {
		fmt.Fprintln(cmd.OutOrStdout(), i18n.T("Open Kremo to sign in to it."))
	}
	return nil
}

func runMCPRemove(cmd *cobra.Command, args []string) error {
	store, err := loadLocalConfig(cmd)
	if err != nil {
		return err
	}
	name := args[0]
	if _, ok := store.Config().MCP[name]; !ok || !mcpServerName(name) {
		return fmt.Errorf("no MCP server named %s is connected", name)
	}
	if err := store.RemoveConfigField(config.ScopeGlobal, "mcp."+name); err != nil {
		return err
	}
	if store, err = loadLocalConfig(cmd); err != nil {
		return err
	}
	if _, still := store.Config().MCP[name]; still {
		return fmt.Errorf("%s is set in a file you wrote, kremorc or the project's: remove it there", name)
	}
	fmt.Fprintf(cmd.OutOrStdout(), i18n.T("Disconnected %s.\n"), name)
	return nil
}

// mcpServerName reports whether a name can be a key of the configuration.
func mcpServerName(name string) bool {
	return name != "" && !strings.ContainsFunc(name, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '_' || r == '-')
	})
}
