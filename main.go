// Package main is the entry point for the Iskro CLI.
package main

import (
	"fmt"
	"os"
	"slices"

	"github.com/Altumptic/Iskro/internal/cmd"
	_ "github.com/Altumptic/Iskro/internal/dns"
	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/Altumptic/Iskro/internal/migrate"
	_ "github.com/joho/godotenv/autoload"
)

func main() {
	migrate.Env()
	if os.Getenv("ISKRO_PROFILE") != "" {
		startProfiling()
	}

	migrateFormerData()
	cmd.Execute()
}

// migrateFormerData brings over settings and keys saved under a former name.
// Projects follow when they are opened. A clean run reads no user data, and
// one that only says its version needs none.
func migrateFormerData() {
	for _, arg := range []string{"--clean", "--version", "-v"} {
		if slices.Contains(os.Args[1:], arg) {
			return
		}
	}
	i18n.Use("")
	done, err := migrate.Global()
	for _, p := range done {
		fmt.Fprintf(os.Stderr, "Iskro: %s → %s\n", p.From, p.To)
	}
	if err != nil {
		// Starting anyway would leave the old settings behind for good.
		fmt.Fprintf(os.Stderr, "Iskro: %s\n", i18n.Say(err.Error()))
		os.Exit(1)
	}
}
