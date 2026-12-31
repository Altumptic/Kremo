//go:build !windows

package gitutil

import "os/exec"

func hideWindow(*exec.Cmd) {}
