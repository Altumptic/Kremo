package server

import (
	"testing"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/stretchr/testify/require"
)

func TestPermissionsOf(t *testing.T) {
	t.Parallel()
	require.Equal(t, KremoPermissions{}, permissionsOf(&config.Config{}))
	some := &config.Config{Permissions: &config.Permissions{AllowedTools: append([]string{"edit"}, webTools...)}}
	require.Equal(t, KremoPermissions{Web: true}, permissionsOf(some), "a group counts only when all of it is allowed")
}
