package server

import (
	"testing"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/stretchr/testify/require"
)

func TestPermissionsOf(t *testing.T) {
	t.Parallel()
	require.Equal(t, IskroPermissions{}, permissionsOf(&config.Config{}))
	some := &config.Config{Permissions: &config.Permissions{AllowedTools: append([]string{"edit"}, webTools...)}}
	require.Equal(t, IskroPermissions{Web: true}, permissionsOf(some), "a group counts only when all of it is allowed")
}
