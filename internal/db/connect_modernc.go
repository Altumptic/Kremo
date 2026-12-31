//go:build (darwin && (amd64 || arm64)) || (freebsd && (amd64 || arm64)) || (linux && (386 || amd64 || arm || arm64 || loong64 || ppc64le || riscv64 || s390x)) || (windows && (386 || amd64 || arm64))

package db

import (
	"database/sql/driver"
	"fmt"
	"net/url"

	"modernc.org/sqlite"
)

// plainConnector opens a database that is not encrypted.
func plainConnector(dbPath string, readOnly bool) (driver.Connector, error) {
	params := url.Values{}
	// Use BEGIN IMMEDIATE so writers acquire the reserved lock up front,
	// preventing deferred-to-writer upgrade deadlocks.
	params.Set("_txlock", "immediate")
	if readOnly {
		// Only set safe pragmas for read-only mode - most pragmas require write access
		params.Set("mode", "ro")
		params.Set("_busy_timeout", busyTimeout)
	} else {
		// Set pragmas for better performance via _pragma query params.
		// Format: _pragma=name(value)
		for _, p := range pragmas {
			// auto_vacuum runs before every _pragma, so busy_timeout must come
			// earlier still or a second process fails instead of waiting.
			if p.name == "auto_vacuum" || p.name == "busy_timeout" {
				params.Set("_"+p.name, p.value)
				continue
			}
			params.Add("_pragma", fmt.Sprintf("%s(%s)", p.name, p.value))
		}
	}
	return sqlite.NewConnector(fmt.Sprintf("file:%s?%s", dsnPathReplacer.Replace(dbPath), params.Encode()))
}
