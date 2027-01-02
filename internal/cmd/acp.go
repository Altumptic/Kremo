package cmd

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/Altumptic/Iskro/internal/acp"
	"github.com/Altumptic/Iskro/internal/client"
	iskrolog "github.com/Altumptic/Iskro/internal/log"
	"github.com/Altumptic/Iskro/internal/proto"
	"github.com/Altumptic/Iskro/internal/server"
	"github.com/spf13/cobra"
)

var acpCmd = &cobra.Command{
	Use:   "acp",
	Short: "Run Iskro as an Agent Client Protocol agent for your editor",
	Long: `Run Iskro (Altumptic) as an Agent Client Protocol (ACP) agent.

Editors that speak ACP, such as Zed, start this command and talk to it over
stdin and stdout. Each thread in the editor is an Iskro session of the project
the editor has open, with Iskro's own tools, permissions and history.

Stdout carries the protocol alone. Logs go to Iskro's log file, and with
--debug to stderr as well.`,
	Example: `
# Start the agent the way an editor does
iskro acp

# Ask before every change, whatever options.default_mode says
iskro acp --normal

# Also log to stderr, which most editors show in their agent logs
iskro acp --debug
`,
	Args: cobra.NoArgs,
	RunE: func(cmd *cobra.Command, _ []string) error {
		// An editor that quits can stop reading before it closes stdin.
		// Writing to it must then fail, not kill Iskro with SIGPIPE before
		// it stops what it started. Unlike ignoring the signal, receiving
		// it leaves the commands Iskro runs with the default.
		sigpipe := make(chan os.Signal, 1)
		signal.Notify(sigpipe, syscall.SIGPIPE)
		defer signal.Stop(sigpipe)
		// Anything but the protocol that writes to stdout goes to stderr.
		out := os.Stdout
		os.Stdout = os.Stderr
		defer func() { os.Stdout = out }()
		return runACP(cmd, os.Stdin, out)
	},
}

// runACP serves ACP over in and out until in closes.
func runACP(cmd *cobra.Command, in io.Reader, out io.Writer) error {
	debug, _ := cmd.Flags().GetBool("debug")
	dataDir, _ := cmd.Flags().GetString("data-dir")
	prompts, err := promptOverrides(cmd)
	if err != nil {
		return err
	}
	store, err := loadLocalConfig(cmd)
	if err != nil {
		return err
	}

	logFile := filepath.Join(store.Config().Options.DataDirectory, "logs", "iskro.log")
	if debug {
		iskrolog.Setup(logFile, debug, os.Stderr)
	} else {
		iskrolog.Setup(logFile, debug)
	}

	mode := requestedPermissionMode(cmd)
	if mode == proto.WorkspacePermissionModeSysadmin {
		fmt.Fprintln(os.Stderr, sysadminModeWarning)
	}
	opts := acp.Options{
		Config:         store,
		DataDir:        dataDir,
		Debug:          debug,
		PermissionMode: mode,
		Prompts:        prompts,
	}
	// In client/server mode the editor's threads join the projects the
	// server holds, beside the TUIs on them, rather than opening them a
	// second time.
	experimental := store.Config().Options.Experimental
	if cmd.Flags().Changed("host") || clientServerEnabled(experimental) {
		experimental.ExportEnv()
		hostURL, err := server.ParseHostURL(clientHost)
		if err != nil {
			return fmt.Errorf("invalid host URL: %v", err)
		}
		if err := ensureServer(cmd, hostURL); err != nil {
			return err
		}
		if debug {
			iskrolog.Setup(logFile, debug, os.Stderr)
		} else {
			iskrolog.Setup(logFile, debug)
		}
		c, err := client.NewClient(store.WorkingDir(), hostURL.Scheme, hostURL.Host)
		if err != nil {
			return err
		}
		opts.Server = c
		opts.RespawnServer = func(context.Context) error { return ensureServer(cmd, hostURL) }
	}
	slog.Info("Starting ACP agent", "cwd", store.WorkingDir(), "server", opts.Server != nil)
	return acp.Serve(cmd.Context(), in, out, opts)
}

// Login subcommand intentionally removed in Iskro (100% local / BYOK mode).
