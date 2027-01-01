package cmd

import (
	"testing"

	"github.com/spf13/cobra"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Kremo/internal/config"
)

func TestStrataRequest(t *testing.T) {
	t.Parallel()
	parse := func(args ...string) (config.StrataRequest, error) {
		cmd := &cobra.Command{}
		for _, name := range []string{"strata", "model", "reasoning-effort"} {
			cmd.Flags().String(name, "", "")
		}
		require.NoError(t, cmd.ParseFlags(args))
		return strataRequest(cmd)
	}

	got, err := parse()
	require.NoError(t, err)
	require.Equal(t, config.StrataRequest{}, got)

	got, err = parse("--strata", "PEAK", "--model", "a/b")
	require.NoError(t, err)
	require.Equal(t, config.StrataRequest{Set: true, Level: config.StrataPeak, KeepModel: true}, got)

	got, err = parse("--strata=off", "--reasoning-effort", "low")
	require.NoError(t, err)
	require.Equal(t, config.StrataRequest{Set: true, KeepEffort: true}, got)

	for _, bad := range []string{"", "highest"} {
		_, err = parse("--strata", bad)
		require.ErrorContains(t, err, "unknown strata level")
	}
}
