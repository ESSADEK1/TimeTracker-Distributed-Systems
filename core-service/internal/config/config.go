// Package config loads runtime settings from the environment and an optional .env file.
package config

import (
	"bufio"
	"errors"
	"os"
	"strings"
)

type Config struct {
	Port           string
	DSN            string
	JWTSecret      []byte
	FrontendOrigin string
	CookieSecure   bool
	Env            string
	StaticDir      string // optional: serve the built frontend from here
	UploadDir      string
}

func (c Config) IsDev() bool { return c.Env != "production" }

// Load reads .env (if present) without overriding variables already set, then validates.
func Load() (Config, error) {
	loadDotEnv(".env")
	c := Config{
		Port:           get("PORT", "8080"),
		DSN:            os.Getenv("DB_DSN"),
		JWTSecret:      []byte(os.Getenv("JWT_SECRET")),
		FrontendOrigin: get("FRONTEND_ORIGIN", "http://localhost:5173"),
		CookieSecure:   get("COOKIE_SECURE", "true") != "false",
		Env:            get("APP_ENV", "production"),
		StaticDir:      os.Getenv("STATIC_DIR"),
		UploadDir:      get("UPLOAD_DIR", "uploads"),
	}
	if c.DSN == "" {
		return c, errors.New("DB_DSN is required")
	}
	if len(c.JWTSecret) < 32 {
		return c, errors.New("JWT_SECRET must be at least 32 characters")
	}
	return c, nil
}

func get(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func loadDotEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	s := bufio.NewScanner(f)
	for s.Scan() {
		line := strings.TrimSpace(s.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		if _, exists := os.LookupEnv(k); !exists {
			os.Setenv(k, strings.Trim(strings.TrimSpace(v), `"`))
		}
	}
}
