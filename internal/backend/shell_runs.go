package backend

import (
	"context"
	"sync"
)

// shellRuns holds the shell commands the user runs in sessions, so that
// stopping a session stops them as well. The zero value is ready to use.
type shellRuns struct {
	mu   sync.Mutex
	next int
	runs map[string]map[int]context.CancelFunc
}

// add remembers a command and returns what forgets it again.
func (s *shellRuns) add(sessionID string, cancel context.CancelFunc) func() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.runs == nil {
		s.runs = map[string]map[int]context.CancelFunc{}
	}
	if s.runs[sessionID] == nil {
		s.runs[sessionID] = map[int]context.CancelFunc{}
	}
	s.next++
	id := s.next
	s.runs[sessionID][id] = cancel
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.runs[sessionID], id)
		if len(s.runs[sessionID]) == 0 {
			delete(s.runs, sessionID)
		}
	}
}

func (s *shellRuns) cancel(sessionID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, stop := range s.runs[sessionID] {
		stop()
	}
}
