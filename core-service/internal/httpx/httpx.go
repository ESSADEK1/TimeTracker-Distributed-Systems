// Package httpx contains small HTTP helpers shared by handlers.
package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Error is an API error with an HTTP status and a stable machine-readable code.
type Error struct {
	Status  int            `json:"-"`
	Code    string         `json:"code"`
	Message string         `json:"message"`
	Extra   map[string]any `json:"extra,omitempty"`
}

func (e *Error) Error() string { return e.Message }

func E(status int, code, msg string) *Error { return &Error{Status: status, Code: code, Message: msg} }

var (
	ErrNotFound     = E(http.StatusNotFound, "not_found", "Not found")
	ErrUnauthorized = E(http.StatusUnauthorized, "unauthorized", "Please sign in")
	ErrForbidden    = E(http.StatusForbidden, "forbidden", "You don't have permission to do that")
)

func BadRequest(msg string) *Error { return E(http.StatusBadRequest, "bad_request", msg) }

// UpgradeRequired is returned when a plan limit or feature gate blocks an action.
func UpgradeRequired(msg, feature string) *Error {
	return &Error{Status: http.StatusPaymentRequired, Code: "upgrade_required", Message: msg, Extra: map[string]any{"feature": feature}}
}

func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

func OK(w http.ResponseWriter, v any) { JSON(w, http.StatusOK, v) }

func Fail(w http.ResponseWriter, err error) {
	var e *Error
	if errors.As(err, &e) {
		JSON(w, e.Status, map[string]any{"error": e})
		return
	}
	log.Printf("internal error: %v", err)
	JSON(w, http.StatusInternalServerError, map[string]any{"error": E(500, "internal", "Something went wrong")})
}

// Handler adapts an error-returning handler to http.HandlerFunc.
func Handler(fn func(w http.ResponseWriter, r *http.Request) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := fn(w, r); err != nil {
			Fail(w, err)
		}
	}
}

// Decode reads a JSON body (max 1 MiB) and rejects unknown fields, so clients
// cannot smuggle privileged attributes into requests.
func Decode(r *http.Request, v any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return BadRequest("Invalid request body: " + err.Error())
	}
	return nil
}

func ClientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func Trim(s string) string { return strings.TrimSpace(s) }

// RateLimiter is a simple fixed-window limiter keyed by string (e.g. IP + route).
type RateLimiter struct {
	mu     sync.Mutex
	limit  int
	window time.Duration
	hits   map[string]*bucket
}

type bucket struct {
	count int
	reset time.Time
}

func NewRateLimiter(limit int, window time.Duration) *RateLimiter {
	rl := &RateLimiter{limit: limit, window: window, hits: map[string]*bucket{}}
	go func() {
		for range time.Tick(window) {
			rl.mu.Lock()
			now := time.Now()
			for k, b := range rl.hits {
				if now.After(b.reset) {
					delete(rl.hits, k)
				}
			}
			rl.mu.Unlock()
		}
	}()
	return rl
}

func (rl *RateLimiter) Allow(key string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	now := time.Now()
	b, ok := rl.hits[key]
	if !ok || now.After(b.reset) {
		rl.hits[key] = &bucket{count: 1, reset: now.Add(rl.window)}
		return true
	}
	b.count++
	return b.count <= rl.limit
}

func (rl *RateLimiter) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !rl.Allow(ClientIP(r) + "|" + r.URL.Path) {
			Fail(w, E(http.StatusTooManyRequests, "rate_limited", "Too many requests, slow down a little"))
			return
		}
		next.ServeHTTP(w, r)
	})
}
