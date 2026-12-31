package mcpregistry

import (
	"slices"
	"strings"

	"github.com/Altumptic/Kremo/internal/config"
)

const (
	hosted = string(config.MCPHttp)
	local  = string(config.MCPStdio)
)

// featured are servers their own makers run or publish. Each one was checked
// to answer, and those with SignIn to let a new client sign in.
var featured = []Server{
	{Name: "context7", Title: "Context7", Publisher: "context7.com", Website: "https://context7.com", Type: hosted, URL: "https://mcp.context7.com/mcp", Description: "Current documentation and code examples for libraries"},
	{Name: "deepwiki", Title: "DeepWiki", Publisher: "deepwiki.com", Website: "https://deepwiki.com", Type: hosted, URL: "https://mcp.deepwiki.com/mcp", Description: "Answers questions about any public GitHub repository"},
	{Name: "grep", Title: "Grep", Publisher: "grep.app", Website: "https://grep.app", Type: hosted, URL: "https://mcp.grep.app", Description: "Searches the code of a million GitHub repositories"},
	{Name: "exa", Title: "Exa", Publisher: "exa.ai", Website: "https://exa.ai", Type: hosted, URL: "https://mcp.exa.ai/mcp", Description: "Searches the web and reads pages"},
	{Name: "microsoft-learn", Title: "Microsoft Learn", Publisher: "microsoft.com", Website: "https://learn.microsoft.com", Type: hosted, URL: "https://learn.microsoft.com/api/mcp", Description: "Official Microsoft and Azure documentation"},
	{Name: "hugging-face", Title: "Hugging Face", Publisher: "huggingface.co", Website: "https://huggingface.co/mcp", Type: hosted, URL: "https://huggingface.co/mcp", Description: "Finds models, datasets and papers"},
	{Name: "cloudflare-docs", Title: "Cloudflare Docs", Publisher: "cloudflare.com", Website: "https://developers.cloudflare.com", Type: hosted, URL: "https://docs.mcp.cloudflare.com/mcp", Description: "Cloudflare documentation"},

	{
		Name: "github", Title: "GitHub", Publisher: "github.com", Website: "https://github.com/settings/personal-access-tokens", Type: hosted, URL: "https://api.githubcopilot.com/mcp/",
		Description: "Repositories, issues, pull requests and Actions",
		Headers:     map[string]string{"Authorization": "Bearer {token}"},
		Inputs:      []Input{{Key: "token", Label: "Personal access token", Description: "Create one in the GitHub settings", Secret: true, Required: true}},
	},
	{Name: "gitlab", Title: "GitLab", Publisher: "gitlab.com", Website: "https://gitlab.com", Type: hosted, URL: "https://gitlab.com/api/v4/mcp", SignIn: true, Description: "Projects, issues and merge requests"},
	{Name: "linear", Title: "Linear", Publisher: "linear.app", Website: "https://linear.app", Type: hosted, URL: "https://mcp.linear.app/mcp", SignIn: true, Description: "Issues, projects and cycles"},
	{Name: "notion", Title: "Notion", Publisher: "notion.com", Website: "https://www.notion.com", Type: hosted, URL: "https://mcp.notion.com/mcp", SignIn: true, Description: "Pages and databases of your workspace"},
	{Name: "sentry", Title: "Sentry", Publisher: "sentry.io", Website: "https://sentry.io", Type: hosted, URL: "https://mcp.sentry.dev/mcp", SignIn: true, Description: "Errors your application reports"},
	{Name: "supabase", Title: "Supabase", Publisher: "supabase.com", Website: "https://supabase.com", Type: hosted, URL: "https://mcp.supabase.com/mcp", SignIn: true, Description: "Databases, migrations and logs of your projects"},
	{Name: "neon", Title: "Neon", Publisher: "neon.com", Website: "https://neon.com", Type: hosted, URL: "https://mcp.neon.tech/mcp", SignIn: true, Description: "Serverless Postgres databases"},
	{Name: "cloudflare", Title: "Cloudflare", Publisher: "cloudflare.com", Website: "https://www.cloudflare.com", Type: hosted, URL: "https://mcp.cloudflare.com/mcp", SignIn: true, Description: "Workers, storage and DNS of your account"},
	{Name: "canva", Title: "Canva", Publisher: "canva.com", Website: "https://www.canva.com", Type: hosted, URL: "https://mcp.canva.com/mcp", SignIn: true, Description: "Creates and edits designs"},
	{Name: "webflow", Title: "Webflow", Publisher: "webflow.com", Website: "https://webflow.com", Type: hosted, URL: "https://mcp.webflow.com/mcp", SignIn: true, Description: "Sites, pages and collections"},
	{Name: "monday", Title: "monday.com", Publisher: "monday.com", Website: "https://monday.com", Type: hosted, URL: "https://mcp.monday.com/mcp", SignIn: true, Description: "Boards, items and updates"},
	{Name: "posthog", Title: "PostHog", Publisher: "posthog.com", Website: "https://posthog.com", Type: hosted, URL: "https://mcp.posthog.com/mcp", SignIn: true, Description: "Product analytics and feature flags"},
	{Name: "tavily", Title: "Tavily", Publisher: "tavily.com", Website: "https://tavily.com", Type: hosted, URL: "https://mcp.tavily.com/mcp", SignIn: true, Description: "Web search made for agents"},

	{Name: "blood-browser", Title: "Blood Browser", Type: local, Command: "blood-browser", Args: []string{"mcp"}, Description: "A browser for security research. It must be installed already"},
	{Name: "playwright", Title: "Playwright", Publisher: "microsoft.com", Website: "https://github.com/microsoft/playwright-mcp", Type: local, Command: "npx", Args: []string{"-y", "@playwright/mcp@latest"}, Description: "Opens pages in a browser, clicks and fills in forms"},
	{Name: "chrome-devtools", Title: "Chrome DevTools", Publisher: "google.com", Website: "https://github.com/ChromeDevTools/chrome-devtools-mcp", Type: local, Command: "npx", Args: []string{"-y", "chrome-devtools-mcp@latest"}, Description: "Finds errors and slow places in a page"},
	{
		Name: "filesystem", Title: "Filesystem", Publisher: "modelcontextprotocol.io", Website: "https://github.com/modelcontextprotocol/servers", Type: local,
		Command: "npx", Args: []string{"-y", "@modelcontextprotocol/server-filesystem", "{folder}"}, Description: "Reads and changes files in one folder",
		Inputs: []Input{{Key: "folder", Label: "Folder", Description: "A dot is the open project", Default: ".", Required: true}},
	},
	{Name: "memory", Title: "Memory", Publisher: "modelcontextprotocol.io", Website: "https://github.com/modelcontextprotocol/servers", Type: local, Command: "npx", Args: []string{"-y", "@modelcontextprotocol/server-memory"}, Description: "Remembers facts between chats"},
	{Name: "sequential-thinking", Title: "Sequential Thinking", Publisher: "modelcontextprotocol.io", Website: "https://github.com/modelcontextprotocol/servers", Type: local, Command: "npx", Args: []string{"-y", "@modelcontextprotocol/server-sequential-thinking"}, Description: "Breaks a hard task into steps"},
	{Name: "fetch", Title: "Fetch", Publisher: "modelcontextprotocol.io", Website: "https://github.com/modelcontextprotocol/servers", Type: local, Command: "uvx", Args: []string{"mcp-server-fetch"}, Description: "Reads web pages as text"},
	{
		Name: "sqlite", Title: "SQLite", Publisher: "modelcontextprotocol.io", Website: "https://github.com/modelcontextprotocol/servers-archived", Type: local,
		Command: "uvx", Args: []string{"mcp-server-sqlite", "--db-path", "{file}"}, Description: "Reads and changes a SQLite database",
		Inputs: []Input{{Key: "file", Label: "Database file", Default: "./data.db", Required: true}},
	},
	{Name: "caido", Title: "Caido", Publisher: "caido.io", Website: "https://caido.io", Type: hosted, URL: "http://127.0.0.1:8080/mcp", Description: "Web security proxy. It must be running on this computer"},
}

// Featured returns the proven servers that match query, or all of them.
func Featured(query string) []Server {
	query = strings.ToLower(strings.TrimSpace(query))
	found := []Server{}
	for _, s := range featured {
		if strings.Contains(strings.ToLower(s.Title+" "+s.Name+" "+s.Description), query) {
			s.Featured = true
			found = append(found, s)
		}
	}
	slices.SortStableFunc(found, func(a, b Server) int { return rank(a, query) - rank(b, query) })
	return found
}

// Find returns the proven server of that name.
func Find(name string) (Server, bool) {
	i := slices.IndexFunc(featured, func(s Server) bool { return s.Name == name })
	if i < 0 {
		return Server{}, false
	}
	s := featured[i]
	s.Featured = true
	return s, true
}
