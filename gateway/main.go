package main

import (
	"crypto/rand"
	"encoding/hex"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func newRequestID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// statusWriter remembers the status code so we can log it.
type statusWriter struct {
	http.ResponseWriter
	status int
}

type rateWindow struct {
	start time.Time
	count int
}

var rateMu sync.Mutex
var rateByClient = map[string]rateWindow{}

func allowRequest(client string, now time.Time) bool {
	rateMu.Lock()
	defer rateMu.Unlock()
	w := rateByClient[client]
	if now.Sub(w.start) >= time.Minute || w.start.IsZero() {
		w = rateWindow{start: now}
	}
	limit, err := strconv.Atoi(os.Getenv("RATE_LIMIT_PER_MINUTE"))
	if err != nil || limit < 1 { limit = 600 }
	if w.count >= limit {
		rateByClient[client] = w
		return false
	}
	w.count++
	rateByClient[client] = w
	if len(rateByClient) > 10000 {
		for k, v := range rateByClient {
			if now.Sub(v.start) > 2*time.Minute {
				delete(rateByClient, k)
			}
		}
	}
	return true
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func newHandler(upstream string, accessLog bool) (http.Handler, error) {
	return newRoutedHandler(upstream, env("TIME_SERVICE_URL", "http://time-service:8081"), accessLog)
}

func newRoutedHandler(upstream, timeUpstream string, accessLog bool) (http.Handler, error) {
	target, err := url.Parse(upstream)
	if err != nil {
		return nil, err
	}

	proxy := httputil.NewSingleHostReverseProxy(target)
	transport := &http.Transport{
		DialContext:           (&net.Dialer{Timeout: 5 * time.Second}).DialContext,
		ResponseHeaderTimeout: 30 * time.Second,
		MaxIdleConns:          500,
		MaxIdleConnsPerHost:   500,
		IdleConnTimeout:       90 * time.Second,
	}
	proxy.Transport = transport
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		log.Printf("upstream error: %s %s: %v", r.Method, r.URL.Path, err)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = w.Write([]byte(`{"error":"upstream unavailable"}`))
	}
	timeTarget, err := url.Parse(timeUpstream)
	if err != nil {
		return nil, err
	}
	timeProxy := httputil.NewSingleHostReverseProxy(timeTarget)
	timeProxy.Transport = transport
	timeProxy.ErrorHandler = proxy.ErrorHandler

	healthClient := &http.Client{Timeout: 2 * time.Second}

	mux := http.NewServeMux()

	// The gateway's own health: it is up, and it reports whether the API answers.
	mux.HandleFunc("/gateway/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		resp, err := healthClient.Get(upstream + "/api/health")
		if err != nil || resp.StatusCode != http.StatusOK {
			if resp != nil {
				resp.Body.Close()
			}
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"gateway":"up","upstream":"down"}`))
			return
		}
		resp.Body.Close()
		_, _ = w.Write([]byte(`{"gateway":"up","upstream":"up"}`))
	})

	// Everything else goes to the API.
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if routesToTime(r.URL.Path) {
			timeProxy.ServeHTTP(w, r)
			return
		}
		proxy.ServeHTTP(w, r)
	})

	// Middleware: request ID + access log.
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		id := r.Header.Get("X-Request-ID")
		if id == "" {
			id = newRequestID()
			r.Header.Set("X-Request-ID", id)
		}
		w.Header().Set("X-Request-ID", id)
		client, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			client = r.RemoteAddr
		}
		if !allowRequest(client, time.Now()) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = w.Write([]byte(`{"error":"rate limit exceeded"}`))
			return
		}

		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		mux.ServeHTTP(sw, r)
		// Access log: skip the Docker healthcheck; can be disabled with ACCESS_LOG=off (load tests).
		if accessLog && r.URL.Path != "/gateway/health" {
			log.Printf("%s %s %d %s id=%s", r.Method, r.URL.Path, sw.status, time.Since(start).Round(time.Microsecond), id)
		}
	})

	return handler, nil
}

func routesToTime(path string) bool {
	if path == "/api/timer" || strings.HasPrefix(path, "/api/timer/") {
		return true
	}
	parts := strings.Split(strings.Trim(path, "/"), "/")
	if len(parts) >= 4 && parts[0] == "api" && parts[1] == "w" {
		if parts[3] == "time-entries" || parts[3] == "timer" || parts[3] == "tags" || parts[3] == "presence" {
			return true
		}
	}
	return false
}

func main() {
	upstream := env("UPSTREAM_URL", "http://api:8080")
	port := env("PORT", "9090")
	accessLog := env("ACCESS_LOG", "on") != "off"
	handler, err := newHandler(upstream, accessLog)
	if err != nil {
		log.Fatalf("bad UPSTREAM_URL: %v", err)
	}
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Printf("gateway listening on :%s, forwarding to %s", port, upstream)
	log.Fatal(srv.ListenAndServe())
}
