package cmd

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/Altumptic/Kremo/internal/client"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/passcode"
	"github.com/Altumptic/Kremo/internal/proto"
	"github.com/Altumptic/Kremo/internal/server"
	"github.com/Altumptic/Kremo/internal/vault"
	"github.com/charmbracelet/x/term"
	"github.com/spf13/cobra"
)

// passcodeEnv carries the passcode to a Kremo that has no terminal to ask on.
const passcodeEnv = "KREMO_PASSCODE"

// spawnedUnlockTimeout is how long a server a client started waits for the
// passcode. The client brings it right away unless it is gone.
const spawnedUnlockTimeout = 2 * time.Minute

var passcodeCmd = &cobra.Command{
	Use:   "passcode",
	Short: "Lock Kremo and encrypt your data with a passcode",
	Long: `With a passcode, Kremo encrypts your chats, saved settings and keys on this
computer and asks for the passcode when it starts. Ctrl+L then locks the
screen at any time, and Kemchyk keeps working behind it.

There is no way to recover a forgotten passcode, or the data it protects.

Files you write yourself (kremorc, kremo.json in your config directory or
project, skills) and logs are not encrypted.`,
	Example: `
# Set a passcode, or change it
kremo passcode set

# Turn it off and decrypt everything
kremo passcode off

# Without a terminal
KREMO_PASSCODE=... kremo run "Summarize this repository"
`,
	Args: cobra.NoArgs,
	RunE: func(cmd *cobra.Command, _ []string) error {
		on, err := passcode.Enabled()
		if err != nil {
			return err
		}
		if on {
			cmd.Println(i18n.T("The passcode is on. Change it with `kremo passcode set`, turn it off with `kremo passcode off`."))
		} else {
			cmd.Println(i18n.T("The passcode is off. Set one with `kremo passcode set`."))
		}
		return nil
	},
}

func init() {
	passcodeCmd.AddCommand(
		&cobra.Command{
			Use:   "set",
			Short: "Set or change the passcode",
			Args:  cobra.NoArgs,
			RunE: func(cmd *cobra.Command, _ []string) error {
				on, err := passcode.Enabled()
				if err != nil {
					return err
				}
				var current string
				if on {
					if current, err = askCurrent(); err != nil {
						return err
					}
				}
				next, err := readPasscode(i18n.T("New passcode: "))
				if err != nil {
					return err
				}
				repeated, err := readPasscode(i18n.T("Repeat it: "))
				if err != nil {
					return err
				}
				if next != repeated {
					return errors.New("the two passcodes differ, nothing was changed")
				}
				skipped, err := passcode.Set(cmd.Context(), current, next)
				if err != nil {
					return err
				}
				if on {
					cmd.Println(i18n.T("Passcode changed."))
				} else {
					cmd.Println(i18n.T("Passcode set, your data is encrypted. A forgotten passcode cannot be recovered."))
				}
				printSkipped(cmd, skipped)
				return nil
			},
		},
		&cobra.Command{
			Use:   "off",
			Short: "Turn the passcode off and decrypt your data",
			Args:  cobra.NoArgs,
			RunE: func(cmd *cobra.Command, _ []string) error {
				if on, err := passcode.Enabled(); err != nil || !on {
					if err == nil {
						cmd.Println(i18n.T("The passcode is already off."))
					}
					return err
				}
				current, err := askCurrent()
				if err != nil {
					return err
				}
				skipped, err := passcode.TurnOff(cmd.Context(), current)
				if err != nil {
					return err
				}
				cmd.Println(i18n.T("Passcode turned off, your data is decrypted."))
				printSkipped(cmd, skipped)
				return nil
			},
		},
	)
	rootCmd.AddCommand(passcodeCmd)
}

func printSkipped(cmd *cobra.Command, skipped []string) {
	for _, dir := range skipped {
		cmd.Printf(i18n.T("Still open in another Kremo, and follows when opened next: %s\n"), dir)
	}
}

func askCurrent() (string, error) {
	for {
		current, err := readPasscode(i18n.T("Current passcode: "))
		if err != nil {
			return "", err
		}
		err = passcode.Check(current)
		if err == nil {
			return current, nil
		}
		var wait *vault.WaitError
		if !errors.Is(err, vault.ErrWrongPasscode) && !errors.As(err, &wait) {
			return "", err
		}
		fmt.Fprintln(os.Stderr, stringErr(err))
	}
}

func stringErr(err error) string {
	s := err.Error()
	return strings.ToUpper(s[:1]) + s[1:] + "."
}

func readPasscode(prompt string) (string, error) {
	if !term.IsTerminal(os.Stdin.Fd()) {
		return "", errors.New("this needs a terminal to type the passcode in")
	}
	fmt.Fprint(os.Stderr, prompt)
	data, err := term.ReadPassword(os.Stdin.Fd())
	fmt.Fprintln(os.Stderr)
	return string(data), err
}

// setupPasscode decides how this process gets the passcode: from the
// environment, which commands the agent runs must not inherit, or by asking.
func setupPasscode() {
	fromEnv, given := os.LookupEnv(passcodeEnv)
	_ = os.Unsetenv(passcodeEnv)
	canAsk := term.IsTerminal(os.Stdin.Fd()) && term.IsTerminal(os.Stderr.Fd())
	if !given && !canAsk {
		return
	}
	vault.Ask = func(_ context.Context, again bool) (string, error) {
		if given {
			if again {
				return "", fmt.Errorf("%s: %w", passcodeEnv, vault.ErrWrongPasscode)
			}
			return fromEnv, nil
		}
		if again {
			fmt.Fprintln(os.Stderr, i18n.T("Wrong passcode, try again."))
		}
		return readPasscode(i18n.T("Kremo passcode: "))
	}
}

// needsPasscode reports whether cmd reads data the passcode protects.
func needsPasscode(cmd *cobra.Command) bool {
	switch cmd {
	case serverCmd, dirsCmd, schemaCmd, passcodeCmd, logsCmd:
		return false
	}
	switch {
	case cmd.Parent() == passcodeCmd, cmd.Name() == "help", cmd.HasParent() && cmd.Parent().Name() == "completion":
		return false
	case cmd == cmd.Root():
		return hasTerminal(term.IsTerminal, os.Stdin.Fd(), os.Stdout.Fd())
	}
	return !strings.HasPrefix(cmd.Name(), "__") && cmd != pinentryGpgCmd
}

// awaitPasscode gets a server the passcode before it reads its config.
func awaitPasscode(ctx context.Context, hostURL *url.URL, token string, spawned, dialing bool) error {
	if dialing {
		return config.RequireVault(ctx) // Nobody can reach it yet.
	}
	if spawned {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, spawnedUnlockTimeout)
		defer cancel()
	}
	return server.AwaitPasscode(ctx, hostURL, token)
}

// unlockServer hands the server on this machine the key this process has,
// when it has just started and waits for one.
func unlockServer(ctx context.Context, hostURL *url.URL, c *client.Client) error {
	state, err := c.LockState(ctx)
	if err != nil {
		slog.Debug("Failed to read the server's lock", "error", err) // An older server has none.
		return nil
	}
	if !state.Locked {
		return nil
	}
	key, ok := vault.Key()
	if !state.Sealed || !ok || server.IsTCP(hostURL) {
		return fmt.Errorf("the server at %s is locked: unlock it there first", hostURL.Redacted())
	}
	if err := c.Unlock(ctx, proto.UnlockRequest{Key: key}); err != nil {
		return fmt.Errorf("failed to unlock the server: %w", err)
	}
	deadline := time.Now().Add(serverReadyTimeout(true))
	for {
		state, err = c.LockState(ctx)
		if err == nil && !state.Locked {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("the server did not start after it was unlocked: %w", err)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
}
