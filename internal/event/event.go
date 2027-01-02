package event

// SetNonInteractive is a no-op; telemetry is completely disabled in Iskro.
func SetNonInteractive(bool) {}

// SetContinueBySessionID is a no-op; telemetry is completely disabled in Iskro.
func SetContinueBySessionID(bool) {}

// SetContinueLastSession is a no-op; telemetry is completely disabled in Iskro.
func SetContinueLastSession(bool) {}

// Init is a no-op; telemetry is completely disabled in Iskro.
func Init() {}

// GetID returns an empty string; Iskro collects no machine or user identifiers.
func GetID() string { return "" }

// send is a no-op; telemetry is completely disabled in Iskro.
func send(string, ...any) {}

// Error is a no-op; telemetry is completely disabled in Iskro.
func Error(any, ...any) {}

// Flush is a no-op; telemetry is completely disabled in Iskro.
func Flush() {}
