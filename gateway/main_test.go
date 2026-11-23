package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGatewayForwardsRequestAndRequestID(t *testing.T) {
	var gotPath, gotID string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotID = r.URL.Path, r.Header.Get("X-Request-ID")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, "upstream response")
	}))
	defer upstream.Close()

	handler, err := newHandler(upstream.URL, false)
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodGet, "/api/plans", nil)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK || recorder.Body.String() != "upstream response" {
		t.Fatalf("gateway response = %d %q", recorder.Code, recorder.Body.String())
	}
	if gotPath != "/api/plans" {
		t.Errorf("upstream path = %q, want /api/plans", gotPath)
	}
	if gotID == "" || recorder.Header().Get("X-Request-ID") != gotID {
		t.Errorf("request ID was not generated and forwarded consistently: upstream=%q response=%q", gotID, recorder.Header().Get("X-Request-ID"))
	}
}

func TestGatewayHealthReportsUpstreamState(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/health" {
			t.Errorf("health path = %q, want /api/health", r.URL.Path)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer upstream.Close()

	handler, err := newHandler(upstream.URL, false)
	if err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/gateway/health", nil))
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), `"upstream":"up"`) {
		t.Fatalf("healthy upstream response = %d %s", recorder.Code, recorder.Body.String())
	}
}

func TestGatewayReturns502WhenUpstreamIsUnavailable(t *testing.T) {
	upstream := httptest.NewServer(http.NotFoundHandler())
	upstreamURL := upstream.URL
	upstream.Close()
	handler, err := newHandler(upstreamURL, false)
	if err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/plans", nil))
	if recorder.Code != http.StatusBadGateway || !strings.Contains(recorder.Body.String(), "upstream unavailable") {
		t.Fatalf("unavailable upstream response = %d %s", recorder.Code, recorder.Body.String())
	}
}
