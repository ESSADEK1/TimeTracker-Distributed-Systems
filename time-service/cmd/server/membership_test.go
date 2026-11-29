package main

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"
)

func TestMembershipCacheUsesValueUntilTTLExpires(t *testing.T) {
	now := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	calls := 0
	cache := newMembershipCache(45*time.Second, func(context.Context, int64, int64) (membershipData, int, error) {
		calls++
		if calls == 1 {
			return membershipData{Role: "member", UserName: "Ada"}, http.StatusOK, nil
		}
		return membershipData{}, 0, errors.New("Core unavailable")
	}, func() time.Time { return now })

	if member, status := cache.get(context.Background(), 7, 3); member.Role != "member" || member.UserName != "Ada" || status != http.StatusOK {
		t.Fatalf("first lookup = %+v, %d", member, status)
	}
	now = now.Add(44 * time.Second)
	if member, status := cache.get(context.Background(), 7, 3); member.Role != "member" || member.UserName != "Ada" || status != http.StatusOK {
		t.Fatalf("cached lookup = %+v, %d", member, status)
	}
	if calls != 1 {
		t.Fatalf("fetch called %d times before expiry, want 1", calls)
	}
	now = now.Add(time.Second)
	if member, status := cache.get(context.Background(), 7, 3); member.Role != "" || status != http.StatusServiceUnavailable {
		t.Fatalf("expired lookup = %+v, %d, want 503", member, status)
	}
	if calls != 2 {
		t.Fatalf("fetch called %d times after expiry, want 2", calls)
	}
}

func TestMembershipCacheDoesNotCacheUnavailableOrDeniedLookup(t *testing.T) {
	calls := 0
	cache := newMembershipCache(30*time.Second, func(context.Context, int64, int64) (membershipData, int, error) {
		calls++
		if calls == 1 {
			return membershipData{}, http.StatusNotFound, nil
		}
		return membershipData{}, 0, errors.New("Core unavailable")
	}, time.Now)
	if _, status := cache.get(context.Background(), 7, 3); status != http.StatusNotFound {
		t.Fatalf("denied status = %d, want 404", status)
	}
	if _, status := cache.get(context.Background(), 7, 3); status != http.StatusServiceUnavailable {
		t.Fatalf("Core outage status = %d, want 503", status)
	}
	if calls != 2 {
		t.Fatalf("fetch called %d times, want 2", calls)
	}
}
