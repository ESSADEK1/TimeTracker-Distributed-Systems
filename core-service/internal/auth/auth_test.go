package auth

import (
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

var secret = []byte("0123456789abcdef0123456789abcdef")

func TestAccessTokenRoundTrip(t *testing.T) {
	tok, err := IssueAccessToken(secret, 42, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	id, err := ParseAccessToken(secret, tok)
	if err != nil || id != 42 {
		t.Fatalf("got %d, %v", id, err)
	}
}

func TestAccessTokenRejectsWrongSecretAndExpiry(t *testing.T) {
	tok, _ := IssueAccessToken(secret, 1, time.Now())
	if _, err := ParseAccessToken([]byte("another-secret-another-secret-xx"), tok); err == nil {
		t.Fatal("token signed with a different secret must be rejected")
	}
	old, _ := IssueAccessToken(secret, 1, time.Now().Add(-time.Hour))
	if _, err := ParseAccessToken(secret, old); err == nil {
		t.Fatal("expired token must be rejected")
	}
}

func TestAccessTokenRejectsNoneAlg(t *testing.T) {
	claims := jwt.RegisteredClaims{Subject: "1", Issuer: "timetracker", ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}
	tok, _ := jwt.NewWithClaims(jwt.SigningMethodNone, claims).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if _, err := ParseAccessToken(secret, tok); err == nil {
		t.Fatal("alg=none must be rejected")
	}
}

func TestPasswordRules(t *testing.T) {
	if _, err := HashPassword("short"); err == nil {
		t.Fatal("short password must be rejected")
	}
	h, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatal(err)
	}
	if !CheckPassword(h, "correct horse battery") || CheckPassword(h, "wrong password") {
		t.Fatal("password check mismatch")
	}
}
