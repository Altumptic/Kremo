package cmd

import (
	"errors"
	"fmt"

	"github.com/spf13/cobra"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/memory"
)

var memoryCmd = &cobra.Command{
	Use:   "memory",
	Short: "Show what Kemchyk remembers between sessions",
	Long:  "Show the notes Kemchyk keeps from one session to the next: about you, which apply everywhere, and about this project.",
	Example: `
# What he remembers here
kremo memory

# Add a note about this project
kremo memory add "Run the tests with task test"

# Add a note about you, for every project
kremo memory add --user "I like short answers"

# Forget a note, named by its text
kremo memory forget "Run the tests with task test"
  `,
	Args: cobra.NoArgs,
	RunE: func(cmd *cobra.Command, _ []string) error {
		cfg, err := memoryConfig(cmd)
		if err != nil {
			return err
		}
		notes, err := memory.Load(cfg.Options.DataDirectory)
		if err != nil {
			return err
		}
		if cfg.Options.DisableMemory {
			fmt.Fprintln(cmd.ErrOrStderr(), i18n.T("Memory is off: Kemchyk does not read or add notes."))
		}
		if notes.Empty() {
			fmt.Fprintln(cmd.OutOrStdout(), i18n.T("Kemchyk remembers nothing yet."))
			return nil
		}
		for _, part := range []struct {
			title string
			notes []string
		}{{"About you", notes.User}, {"About this project", notes.Project}} {
			if len(part.notes) == 0 {
				continue
			}
			fmt.Fprintln(cmd.OutOrStdout(), i18n.T(part.title))
			for _, note := range part.notes {
				fmt.Fprintln(cmd.OutOrStdout(), "  - "+note)
			}
		}
		return nil
	},
}

var memoryAddCmd = &cobra.Command{
	Use:   "add <note>",
	Short: "Add a note",
	Args:  cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		cfg, err := memoryConfig(cmd)
		if err != nil {
			return err
		}
		return memory.Save(cmd.Context(), memoryScope(cmd), cfg.Options.DataDirectory, args[0])
	},
}

var memoryForgetCmd = &cobra.Command{
	Use:   "forget <note>",
	Short: "Forget a note, named by its text",
	Args:  cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		cfg, err := memoryConfig(cmd)
		if err != nil {
			return err
		}
		dir := cfg.Options.DataDirectory
		err = memory.Forget(cmd.Context(), memoryScope(cmd), dir, args[0])
		// Without the flag a note is looked for in both lists.
		if errors.Is(err, memory.ErrUnknown) && !cmd.Flags().Changed("user") {
			err = memory.Forget(cmd.Context(), memory.User, dir, args[0])
		}
		return err
	},
}

func init() {
	for _, cmd := range []*cobra.Command{memoryAddCmd, memoryForgetCmd} {
		cmd.Flags().Bool("user", false, "A note about you, for every project")
		memoryCmd.AddCommand(cmd)
	}
}

func memoryScope(cmd *cobra.Command) memory.Scope {
	if user, _ := cmd.Flags().GetBool("user"); user {
		return memory.User
	}
	return memory.Project
}

func memoryConfig(cmd *cobra.Command) (*config.Config, error) {
	cwd, err := ResolveCwd(cmd)
	if err != nil {
		return nil, err
	}
	dataDir, _ := cmd.Flags().GetString("data-dir")
	store, err := config.Init(cmd.Context(), cwd, dataDir, false)
	if err != nil {
		return nil, fmt.Errorf("failed to initialize config: %w", err)
	}
	return store.Config(), nil
}
