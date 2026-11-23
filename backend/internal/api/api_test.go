package api

// Integration tests against a real MariaDB. They run only when TEST_DB_DSN is set and
// that database is wiped at the start, so never point it at real data.
//   TEST_DB_DSN="user:pass@tcp(127.0.0.1:3306)/timetracker_test?parseTime=true&loc=UTC&multiStatements=true" go test ./...

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"timetracker/internal/auth"
	"timetracker/internal/config"
	"timetracker/internal/db"
	"timetracker/internal/httpx"
)

func setup(t *testing.T) (*httptest.Server, *sql.DB) {
	dsn := os.Getenv("TEST_DB_DSN")
	if dsn == "" {
		t.Skip("TEST_DB_DSN not set")
	}
	if !strings.Contains(dsn, "_test") {
		t.Fatal("TEST_DB_DSN must point at a *_test database")
	}
	d, err := db.Open(dsn)
	if err != nil {
		t.Fatal(err)
	}
	var tables []string
	rows, _ := d.Query(`SHOW TABLES`)
	for rows.Next() {
		var n string
		rows.Scan(&n)
		tables = append(tables, "`"+n+"`")
	}
	rows.Close()
	if len(tables) > 0 {
		if _, err := d.Exec(`SET FOREIGN_KEY_CHECKS=0; DROP TABLE ` + strings.Join(tables, ",") + `; SET FOREIGN_KEY_CHECKS=1;`); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Migrate(d); err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{JWTSecret: []byte("test-secret-test-secret-test-secret!"), FrontendOrigin: "http://localhost:5173", Env: "test", UploadDir: t.TempDir()}
	srv := New(d, cfg)
	srv.authLimiter = httpx.NewRateLimiter(1000, time.Minute)
	ts := httptest.NewServer(srv.Router())
	t.Cleanup(func() { ts.Close(); d.Close() })
	return ts, d
}

type testClient struct {
	t    *testing.T
	base string
	hc   *http.Client
	csrf string
}

func newClient(t *testing.T, base string) *testClient {
	jar, _ := cookiejar.New(nil)
	c := &testClient{t: t, base: base, hc: &http.Client{Jar: jar}}
	var out struct{ CsrfToken string }
	c.do("GET", "/api/auth/csrf", nil, &out)
	c.csrf = out.CsrfToken
	return c
}

func (c *testClient) do(method, path string, body any, out any) int {
	var buf bytes.Buffer
	if body != nil {
		json.NewEncoder(&buf).Encode(body)
	}
	req, _ := http.NewRequest(method, c.base+path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if c.csrf != "" {
		req.Header.Set(csrfHeader, c.csrf)
	}
	res, err := c.hc.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	if out != nil {
		json.NewDecoder(res.Body).Decode(out)
	}
	return res.StatusCode
}

type meResp struct {
	User struct {
		ID              int64
		IsPlatformAdmin bool
	}
	Workspaces []struct {
		ID     int64
		PlanID string
	}
}

func register(t *testing.T, c *testClient, email string) meResp {
	var me meResp
	if code := c.do("POST", "/api/auth/register", map[string]any{"name": "Test User", "email": email, "password": "password123"}, &me); code != 200 {
		t.Fatalf("register %s: %d", email, code)
	}
	return me
}

func TestCSRFRequired(t *testing.T) {
	ts, _ := setup(t)
	c := newClient(t, ts.URL)
	c.csrf = ""
	if code := c.do("POST", "/api/auth/register", map[string]any{"name": "x", "email": "x@example.com", "password": "password123"}, nil); code != 403 {
		t.Fatalf("missing CSRF token should be 403, got %d", code)
	}
}

func TestCannotSelfAssignAdminAtSignup(t *testing.T) {
	ts, _ := setup(t)
	c := newClient(t, ts.URL)
	code := c.do("POST", "/api/auth/register", map[string]any{"name": "Eve", "email": "eve@example.com", "password": "password123", "isPlatformAdmin": true}, nil)
	if code != 400 {
		t.Fatalf("unknown privileged field should be rejected, got %d", code)
	}
	me := register(t, c, "eve2@example.com")
	if me.User.IsPlatformAdmin {
		t.Fatal("sign-up must never create an admin")
	}
	if code := c.do("PATCH", "/api/me", map[string]any{"isPlatformAdmin": true}, nil); code != 400 {
		t.Fatalf("profile update with admin flag should be rejected, got %d", code)
	}
}

func TestAdminRoutesHiddenFromNonAdmins(t *testing.T) {
	ts, _ := setup(t)
	c := newClient(t, ts.URL)
	register(t, c, "user@example.com")
	for _, p := range []string{"/api/admin/grants", "/api/admin/users", "/api/admin/stats"} {
		if code := c.do("GET", p, nil, nil); code != 404 {
			t.Fatalf("%s should be 404 for non-admins, got %d", p, code)
		}
	}
	if code := c.do("POST", "/api/admin/grants", map[string]any{"workspaceId": 1, "plan": "enterprise", "reason": "please", "password": "password123"}, nil); code != 404 {
		t.Fatalf("grant should be 404 for non-admins, got %d", code)
	}
	// A token signed with another secret is rejected outright.
	forged, _ := auth.IssueAccessToken([]byte("attacker-secret-attacker-secret-xx"), 1, time.Now())
	u, _ := url.Parse(ts.URL)
	anon := newClient(t, ts.URL)
	anon.hc.Jar.SetCookies(u, []*http.Cookie{{Name: accessCookie, Value: forged, Path: "/api"}})
	if code := anon.do("GET", "/api/admin/grants", nil, nil); code != 401 {
		t.Fatalf("forged token should be 401, got %d", code)
	}
}

func TestAdminGrantLifecycle(t *testing.T) {
	ts, d := setup(t)
	userC := newClient(t, ts.URL)
	user := register(t, userC, "customer@example.com")
	wsID := user.Workspaces[0].ID

	adminC := newClient(t, ts.URL)
	admin := register(t, adminC, "admin@example.com")
	d.Exec(`UPDATE users SET is_platform_admin = 1 WHERE id = ?`, admin.User.ID)

	grant := map[string]any{"workspaceId": wsID, "plan": "business", "reason": "Startup program", "password": "wrong-password"}
	if code := adminC.do("POST", "/api/admin/grants", grant, nil); code != 403 {
		t.Fatalf("wrong step-up password should be 403, got %d", code)
	}
	grant["password"] = "password123"
	var created struct {
		ID            int64
		EffectivePlan string
	}
	if code := adminC.do("POST", "/api/admin/grants", grant, &created); code != 201 || created.EffectivePlan != "business" {
		t.Fatalf("grant failed: %d %+v", code, created)
	}
	var me meResp
	userC.do("GET", "/api/me", nil, &me)
	if me.Workspaces[0].PlanID != "business" {
		t.Fatalf("user should now be on business, got %s", me.Workspaces[0].PlanID)
	}
	var n int
	d.QueryRow(`SELECT COUNT(*) FROM audit_logs WHERE action = 'admin.plan_granted' AND actor_id = ?`, admin.User.ID).Scan(&n)
	if n != 1 {
		t.Fatal("grant must be audited")
	}
	// The customer, even as workspace owner, cannot revoke or grant.
	if code := userC.do("POST", fmt.Sprintf("/api/admin/grants/%d/revoke", created.ID), map[string]any{"password": "password123"}, nil); code != 404 {
		t.Fatalf("non-admin revoke should be 404, got %d", code)
	}
	if code := adminC.do("POST", fmt.Sprintf("/api/admin/grants/%d/revoke", created.ID), map[string]any{"password": "password123", "reason": "ended"}, nil); code != 200 {
		t.Fatalf("revoke failed: %d", code)
	}
	userC.do("GET", "/api/me", nil, &me)
	if me.Workspaces[0].PlanID != "free" {
		t.Fatalf("after revoke plan should be free, got %s", me.Workspaces[0].PlanID)
	}
	// Removing the admin flag in the database takes effect on the very next request.
	d.Exec(`UPDATE users SET is_platform_admin = 0 WHERE id = ?`, admin.User.ID)
	if code := adminC.do("GET", "/api/admin/grants", nil, nil); code != 404 {
		t.Fatalf("demoted admin should get 404, got %d", code)
	}
}

func TestFreeProjectLimitAndCheckout(t *testing.T) {
	ts, _ := setup(t)
	c := newClient(t, ts.URL)
	me := register(t, c, "owner@example.com")
	base := fmt.Sprintf("/api/w/%d", me.Workspaces[0].ID)
	for i := 1; i <= 10; i++ {
		if code := c.do("POST", base+"/projects", map[string]any{"name": fmt.Sprintf("P%d", i)}, nil); code != 201 {
			t.Fatalf("project %d: %d", i, code)
		}
	}
	var e struct{ Error struct{ Code string } }
	if code := c.do("POST", base+"/projects", map[string]any{"name": "P11"}, &e); code != 402 || e.Error.Code != "upgrade_required" {
		t.Fatalf("11th project should require upgrade, got %d %s", code, e.Error.Code)
	}
	if code := c.do("POST", base+"/billing/checkout", map[string]any{"plan": "pro", "seats": 1, "cardName": "T", "cardNumber": "4242 4242 4242 4242", "expiry": "12/99", "cvc": "123"}, nil); code != 400 {
		t.Fatalf("far-future expiry should be rejected, got %d", code)
	}
	if code := c.do("POST", base+"/billing/checkout", map[string]any{"plan": "pro", "seats": 1, "cardName": "T", "cardNumber": "4242 4242 4242 4242", "expiry": "12/30", "cvc": "123"}, nil); code != 200 {
		t.Fatalf("checkout failed: %d", code)
	}
	if code := c.do("POST", base+"/projects", map[string]any{"name": "P11"}, nil); code != 201 {
		t.Fatalf("pro should allow 11th project, got %d", code)
	}
	if code := c.do("POST", base+"/billing/checkout", map[string]any{"plan": "enterprise", "cardName": "T", "cardNumber": "4242424242424242", "expiry": "12/30", "cvc": "123"}, nil); code != 400 {
		t.Fatalf("enterprise must not be self-serve, got %d", code)
	}
}

func TestSingleRunningTimerAndIsolation(t *testing.T) {
	ts, d := setup(t)
	c := newClient(t, ts.URL)
	me := register(t, c, "timer@example.com")
	base := fmt.Sprintf("/api/w/%d", me.Workspaces[0].ID)
	for i := 0; i < 3; i++ {
		if code := c.do("POST", base+"/timer/start", map[string]any{"description": "work"}, nil); code != 201 {
			t.Fatalf("start %d: %d", i, code)
		}
	}
	var running int
	d.QueryRow(`SELECT COUNT(*) FROM time_entries WHERE end_at IS NULL AND user_id = ?`, me.User.ID).Scan(&running)
	if running != 1 {
		t.Fatalf("expected exactly 1 running timer, got %d", running)
	}
	other := newClient(t, ts.URL)
	register(t, other, "other@example.com")
	if code := other.do("GET", base+"/projects", nil, nil); code != 404 {
		t.Fatalf("non-members must not see another workspace, got %d", code)
	}
}

func (c *testClient) upload(path, filename string, content []byte) (int, map[string]any) {
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("file", filename)
	fw.Write(content)
	mw.Close()
	req, _ := http.NewRequest("POST", c.base+path, &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set(csrfHeader, c.csrf)
	res, err := c.hc.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	out := map[string]any{}
	json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out
}

// A 1x1 PNG.
var tinyPNG = []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0, 1, 0, 0, 5, 0, 1, 0x0d, 0x0a, 0x2d, 0xb4, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82}

func TestAttachmentsAreSafeAndIsolated(t *testing.T) {
	ts, _ := setup(t)
	c := newClient(t, ts.URL)
	me := register(t, c, "files@example.com")
	base := fmt.Sprintf("/api/w/%d", me.Workspaces[0].ID)
	var p struct{ FirstBoardID int64 }
	c.do("POST", base+"/projects", map[string]any{"name": "Files"}, &p)
	var board struct{ Columns []struct{ ID int64 } }
	c.do("GET", fmt.Sprintf("%s/boards/%d", base, p.FirstBoardID), nil, &board)
	var task struct{ ID int64 }
	c.do("POST", base+"/tasks", map[string]any{"columnId": board.Columns[0].ID, "title": "With files"}, &task)

	code, img := c.upload(fmt.Sprintf("%s/tasks/%d/attachments", base, task.ID), "pic.png", tinyPNG)
	if code != 201 || img["isImage"] != true {
		t.Fatalf("image upload: %d %v", code, img)
	}
	code, html := c.upload(fmt.Sprintf("%s/tasks/%d/attachments", base, task.ID), "evil.html", []byte("<html><script>alert(1)</script></html>"))
	if code != 201 || html["isImage"] == true {
		t.Fatalf("html upload: %d %v", code, html)
	}
	// HTML must never be served inline.
	res, _ := c.hc.Get(ts.URL + html["url"].(string))
	if ct := res.Header.Get("Content-Type"); ct != "application/octet-stream" || !strings.HasPrefix(res.Header.Get("Content-Disposition"), "attachment") {
		t.Fatalf("html served unsafely: %s / %s", ct, res.Header.Get("Content-Disposition"))
	}
	res.Body.Close()
	res, _ = c.hc.Get(ts.URL + img["url"].(string))
	if res.Header.Get("Content-Type") != "image/png" {
		t.Fatalf("png should be inline image, got %s", res.Header.Get("Content-Type"))
	}
	res.Body.Close()
	// The first image became the card cover.
	var tk struct{ CoverUrl *string }
	c.do("GET", fmt.Sprintf("%s/tasks/%d", base, task.ID), nil, &struct{ Task *struct{ CoverUrl *string } }{Task: &tk})
	if tk.CoverUrl == nil {
		t.Fatal("first image should become the cover")
	}
	// Another user cannot fetch the file.
	other := newClient(t, ts.URL)
	register(t, other, "nosy@example.com")
	res, _ = other.hc.Get(ts.URL + img["url"].(string))
	if res.StatusCode != 404 {
		t.Fatalf("outsider got %d for attachment", res.StatusCode)
	}
	res.Body.Close()
	// Free plan: 10 MB limit returns 402.
	big := bytes.Repeat([]byte("a"), 11<<20)
	if code, _ := c.upload(fmt.Sprintf("%s/tasks/%d/attachments", base, task.ID), "big.bin", big); code != 402 {
		t.Fatalf("oversized upload should be 402, got %d", code)
	}
}

func TestPreferencesSessionsAndStopAt(t *testing.T) {
	ts, _ := setup(t)
	c := newClient(t, ts.URL)
	me := register(t, c, "prefs@example.com")
	if code := c.do("PATCH", "/api/me/preferences", map[string]any{"accent": "ocean", "idleMinutes": 10}, nil); code != 200 {
		t.Fatalf("valid prefs: %d", code)
	}
	if code := c.do("PATCH", "/api/me/preferences", map[string]any{"accent": "<script>"}, nil); code != 400 {
		t.Fatalf("invalid accent should be 400, got %d", code)
	}
	if code := c.do("PATCH", "/api/me/preferences", map[string]any{"isPlatformAdmin": true}, nil); code != 400 {
		t.Fatalf("unknown pref should be 400, got %d", code)
	}
	var meResp struct {
		User struct{ Preferences map[string]any }
	}
	c.do("GET", "/api/me", nil, &meResp)
	if meResp.User.Preferences["accent"] != "ocean" {
		t.Fatalf("prefs not saved: %v", meResp.User.Preferences)
	}

	// Second device, then revoke others from the first.
	c2 := newClient(t, ts.URL)
	c2.do("POST", "/api/auth/login", map[string]any{"email": "prefs@example.com", "password": "password123"}, nil)
	var sess struct{ Sessions []struct{ Current bool } }
	c.do("GET", "/api/me/sessions", nil, &sess)
	if len(sess.Sessions) != 2 {
		t.Fatalf("expected 2 sessions, got %d", len(sess.Sessions))
	}
	c.do("POST", "/api/me/sessions/revoke-others", nil, nil)
	if code := c2.do("POST", "/api/auth/refresh", nil, nil); code != 401 {
		t.Fatalf("revoked device should not refresh, got %d", code)
	}

	base := fmt.Sprintf("/api/w/%d", me.Workspaces[0].ID)
	var e struct {
		ID      int64
		StartAt time.Time
	}
	c.do("POST", base+"/timer/start", map[string]any{"description": "idle test"}, &e)
	var stopped struct{ Entry struct{ EndAt time.Time } }
	at := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339) // before start: clamped to start+1s
	c.do("POST", base+"/timer/stop", map[string]any{"at": at}, &stopped)
	if d := stopped.Entry.EndAt.Sub(e.StartAt); d < 0 || d > 2*time.Second {
		t.Fatalf("stop-at should clamp to start, got %v", d)
	}
}

func TestMembersOnlyReportOnThemselves(t *testing.T) {
	ts, _ := setup(t)
	owner := newClient(t, ts.URL)
	o := register(t, owner, "boss@example.com")
	base := fmt.Sprintf("/api/w/%d", o.Workspaces[0].ID)
	var inv struct{ Link string }
	if code := owner.do("POST", base+"/invites", map[string]any{"email": "dev@example.com"}, &inv); code != 201 {
		t.Fatalf("invite: %d", code)
	}
	token := inv.Link[strings.LastIndex(inv.Link, "/")+1:]
	member := newClient(t, ts.URL)
	m := register(t, member, "dev@example.com")
	if code := member.do("POST", "/api/invites/"+token+"/accept", nil, nil); code != 200 {
		t.Fatalf("accept: %d", code)
	}
	day := time.Now().UTC().Add(-3 * time.Hour)
	entry := func(c *testClient) {
		c.do("POST", base+"/time-entries", map[string]any{"description": "work", "startAt": day.Format(time.RFC3339), "endAt": day.Add(time.Hour).Format(time.RFC3339)}, nil)
	}
	entry(owner)
	entry(member)
	qs := fmt.Sprintf("?from=%s&to=%s", url.QueryEscape(day.Add(-time.Hour).Format(time.RFC3339)), url.QueryEscape(time.Now().UTC().Add(time.Hour).Format(time.RFC3339)))
	var rep struct {
		Scope        string
		TotalSeconds int64
		ByUser       []struct{ Label string }
	}
	member.do("GET", base+"/reports/summary"+qs+fmt.Sprintf("&userId=%d", o.User.ID), nil, &rep)
	if rep.Scope != "self" || rep.TotalSeconds != 3600 || len(rep.ByUser) != 1 {
		t.Fatalf("member must only see own time even when asking for another user: %+v", rep)
	}
	owner.do("GET", base+"/reports/summary"+qs, nil, &rep)
	if rep.Scope != "team" || rep.TotalSeconds != 7200 {
		t.Fatalf("owner should see the team: %+v", rep)
	}
	if code := member.do("GET", base+fmt.Sprintf("/time-entries?userId=%d", o.User.ID), nil, nil); code != 403 {
		t.Fatalf("member listing another user's entries should be 403, got %d", code)
	}
	res, _ := member.hc.Get(ts.URL + base + "/reports/export.csv" + qs)
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if lines := strings.Count(strings.TrimSpace(string(body)), "\n"); lines != 1 {
		t.Fatalf("member CSV should contain exactly their one entry, got %d rows", lines)
	}
	_ = m
}

func TestContactForm(t *testing.T) {
	ts, d := setup(t)
	c := newClient(t, ts.URL)
	if code := c.do("POST", "/api/contact", map[string]any{"name": "Ada", "email": "ada@example.com", "topic": "sales", "message": "short"}, nil); code != 400 {
		t.Fatalf("too-short message should be 400, got %d", code)
	}
	if code := c.do("POST", "/api/contact", map[string]any{"name": "Ada", "email": "ada@example.com", "topic": "sales", "message": "We'd like a demo for 40 people."}, nil); code != 201 {
		t.Fatalf("contact: %d", code)
	}
	c.do("POST", "/api/contact", map[string]any{"name": "Bot", "email": "bot@example.com", "message": "buy cheap stuff now!!", "website": "spam.example"}, nil)
	var n int
	d.QueryRow(`SELECT COUNT(*) FROM contact_messages`).Scan(&n)
	if n != 1 {
		t.Fatalf("expected 1 stored message (honeypot dropped), got %d", n)
	}
	if code := c.do("GET", "/api/admin/messages", nil, nil); code != 401 {
		t.Fatalf("anonymous must be rejected, got %d", code)
	}
	register(t, c, "visitor@example.com")
	if code := c.do("GET", "/api/admin/messages", nil, nil); code != 404 {
		t.Fatalf("messages must be admin-only, got %d", code)
	}
}
