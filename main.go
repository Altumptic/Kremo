// Package main is the entry point for the Kremo CLI.
package main

import (
	"fmt"
	"os"
	"slices"

	"github.com/Altumptic/Kremo/internal/cmd"
	_ "github.com/Altumptic/Kremo/internal/dns"
	"github.com/Altumptic/Kremo/internal/migrate"
	_ "github.com/joho/godotenv/autoload"
)

func main() {
	if os.Getenv("KREMO_PROFILE") != "" {
		startProfiling()
	}

	migrateLegacyData()
	cmd.Execute()
}

// migrateLegacyData copies sessions and settings saved before the rename to
// Kremo. A clean run reads no user data, so it copies none either.
func migrateLegacyData() {
	if slices.Contains(os.Args[1:], "--clean") {
		return
	}
	wd, err := os.Getwd()
	if err != nil {
		wd = ""
	}
	done, err := migrate.Run(migrate.Pairs(wd))
	for _, p := range done {
		fmt.Fprintf(os.Stderr, "Kremo: copied %s to %s\n", p.From, p.To)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "Kremo: could not copy older data: %v\n", err)
	}
}
