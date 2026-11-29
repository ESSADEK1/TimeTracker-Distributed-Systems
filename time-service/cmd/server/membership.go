package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"sync"
	"time"
)

type membershipKey struct {
	userID      int64
	workspaceID int64
}

type membershipValue struct {
	member    membershipData
	expiresAt time.Time
}

type membershipData struct {
	Role      string `json:"role"`
	UserName  string `json:"userName"`
	UserColor string `json:"userColor"`
}

type membershipCache struct {
	mu      sync.Mutex
	ttl     time.Duration
	now     func() time.Time
	fetch   func(context.Context, int64, int64) (membershipData, int, error)
	entries map[membershipKey]membershipValue
}

func newMembershipCache(ttl time.Duration, fetch func(context.Context, int64, int64) (membershipData, int, error), now func() time.Time) *membershipCache {
	if now == nil {
		now = time.Now
	}
	return &membershipCache{ttl: ttl, now: now, fetch: fetch, entries: make(map[membershipKey]membershipValue)}
}

func (c *membershipCache) get(ctx context.Context, userID, workspaceID int64) (membershipData, int) {
	key := membershipKey{userID: userID, workspaceID: workspaceID}
	c.mu.Lock()
	if value, ok := c.entries[key]; ok && c.now().Before(value.expiresAt) {
		c.mu.Unlock()
		return value.member, http.StatusOK
	}
	c.mu.Unlock()

	member, status, err := c.fetch(ctx, userID, workspaceID)
	if err != nil {
		return membershipData{}, http.StatusServiceUnavailable
	}
	if status == http.StatusOK && member.Role != "" {
		c.mu.Lock()
		c.entries[key] = membershipValue{member: member, expiresAt: c.now().Add(c.ttl)}
		c.mu.Unlock()
		return member, http.StatusOK
	}
	if status == http.StatusOK {
		return membershipData{}, http.StatusServiceUnavailable
	}
	return membershipData{}, status
}

func membershipTTL() time.Duration {
	seconds, err := strconv.Atoi(env("MEMBERSHIP_CACHE_TTL_SECONDS", "45"))
	if err != nil || seconds < 30 || seconds > 60 {
		seconds = 45
	}
	return time.Duration(seconds) * time.Second
}

func fetchMembership(ctx context.Context, userID, workspaceID int64) (membershipData, int, error) {
	base := env("CORE_SERVICE_URL", "http://core-service:8080/api")
	target, err := url.Parse(fmt.Sprintf("%s/internal/workspaces/%d/members/%d", base, workspaceID, userID))
	if err != nil {
		return membershipData{}, 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return membershipData{}, 0, err
	}
	req.Header.Set("X-Service-Token", env("CORE_SERVICE_TOKEN", ""))
	resp, err := (&http.Client{Timeout: 2 * time.Second}).Do(req)
	if err != nil {
		return membershipData{}, 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return membershipData{}, resp.StatusCode, nil
	}
	var result membershipData
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return membershipData{}, 0, err
	}
	return result, http.StatusOK, nil
}
