package main

import (
	"testing"
	"time"
)

func TestRoutesToTime(t *testing.T) {
	for _, p := range []string{"/api/timer", "/api/w/12/time-entries", "/api/w/12/timer/start", "/api/w/12/tags", "/api/w/12/presence"} {
		if !routesToTime(p) {
			t.Errorf("expected %s to route to Time", p)
		}
	}
	for _, p := range []string{"/api/me", "/api/w/12/projects", "/api/w/12/reports"} {
		if routesToTime(p) {
			t.Errorf("unexpected Time route for %s", p)
		}
	}
}

func TestRateLimitWindow(t *testing.T) {
	id := "test-client-" + time.Now().Format("150405.000000000")
	now := time.Now()
	for i := 0; i < 600; i++ {
		if !allowRequest(id, now) {
			t.Fatalf("request %d unexpectedly blocked", i+1)
		}
	}
	if allowRequest(id, now) {
		t.Fatal("request above limit was allowed")
	}
	if !allowRequest(id, now.Add(time.Minute)) {
		t.Fatal("new minute did not reset window")
	}
}
