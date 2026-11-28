// Command server runs the TimeTracker API and its maintenance subcommands.
//
//	server [serve]                                    start the HTTP API (migrates first)
//	server migrate                                    apply database migrations
//	server create-admin -email E -name N [-password P] create a platform admin
//	server promote-admin -email E                     make an existing user a platform admin
//	server demote-admin -email E                      remove platform-admin rights
//	server seed [-reset | -check]                     load demo data (development only)
//
// Platform-admin rights can only be granted here, by someone with shell access to the
// server and its database credentials. No HTTP endpoint can set them.
package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"flag"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata"

	"timetracker/internal/api"
	"timetracker/internal/auth"
	"timetracker/internal/config"
	"timetracker/internal/db"
	"timetracker/internal/seed"
)

func main() {
	cmd := "serve"
	args := os.Args[1:]
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		cmd, args = args[0], args[1:]
	}
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}
	d, err := db.Open(cfg.DSN)
	if err != nil {
		log.Fatal(err)
	}
	defer d.Close()

	switch cmd {
	case "serve":
		must(db.Migrate(d))
		serve(d, cfg)
	case "migrate":
		must(db.Migrate(d))
		fmt.Println("migrations up to date")
	case "create-admin":
		must(db.Migrate(d))
		must(createAdmin(d, args))
	case "promote-admin":
		must(setAdmin(d, args, true))
	case "demote-admin":
		must(setAdmin(d, args, false))
	case "seed":
		if !cfg.IsDev() {
			log.Fatal("seed is only available when APP_ENV=development")
		}
		fs := flag.NewFlagSet("seed", flag.ExitOnError)
		reset := fs.Bool("reset", false, "delete the demo users and their workspaces first, then reload with today's dates")
		check := fs.Bool("check", false, "load the demo data in a transaction and roll it back (changes nothing)")
		_ = fs.Parse(args)
		must(db.Migrate(d))
		if *check {
			must(seed.Check(context.Background(), d))
			return
		}
		if *reset {
			must(seed.Reset(context.Background(), d))
		}
		must(seed.Run(context.Background(), d))
	default:
		log.Fatalf("unknown command %q", cmd)
	}
}

func must(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func serve(d *sql.DB, cfg config.Config) {
	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           api.New(d, cfg).Router(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	go func() {
		log.Printf("TimeTracker API listening on http://localhost:%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}

func randomPassword() string {
	const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	b := make([]byte, 18)
	for i := range b {
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(chars))))
		b[i] = chars[n.Int64()]
	}
	return string(b)
}

func createAdmin(d *sql.DB, args []string) error {
	fs := flag.NewFlagSet("create-admin", flag.ExitOnError)
	email := fs.String("email", "", "admin email")
	name := fs.String("name", "Platform Admin", "display name")
	password := fs.String("password", "", "password (generated if empty)")
	_ = fs.Parse(args)
	e := strings.ToLower(strings.TrimSpace(*email))
	if e == "" || !strings.Contains(e, "@") {
		return errors.New("-email is required")
	}
	pw := *password
	generated := pw == ""
	if generated {
		pw = randomPassword()
	}
	hash, err := auth.HashPassword(pw)
	if err != nil {
		return err
	}
	tx, err := d.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.Exec(`INSERT INTO users (email, name, password_hash, is_platform_admin) VALUES (?, ?, ?, 1)`, e, *name, hash)
	if err != nil {
		if strings.Contains(err.Error(), "Duplicate") {
			return fmt.Errorf("user %s already exists; use `promote-admin -email %s` instead", e, e)
		}
		return err
	}
	uid, _ := res.LastInsertId()
	wres, err := tx.Exec(`INSERT INTO workspaces (name, owner_id) VALUES (?, ?)`, "Admin workspace", uid)
	if err != nil {
		return err
	}
	wsID, _ := wres.LastInsertId()
	if _, err := tx.Exec(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'owner')`, wsID, uid); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO audit_logs (actor_id, action, target, ip, meta) VALUES (NULL, 'admin.created_via_cli', ?, 'cli', '{}')`, e); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	fmt.Printf("Platform admin created: %s\n", e)
	if generated {
		fmt.Printf("Generated password: %s\n(Store it safely and change it after first login.)\n", pw)
	}
	return nil
}

func setAdmin(d *sql.DB, args []string, admin bool) error {
	fs := flag.NewFlagSet("admin", flag.ExitOnError)
	email := fs.String("email", "", "user email")
	_ = fs.Parse(args)
	e := strings.ToLower(strings.TrimSpace(*email))
	res, err := d.Exec(`UPDATE users SET is_platform_admin = ? WHERE email = ?`, admin, e)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return fmt.Errorf("no user with email %q (or already in that state)", e)
	}
	action := "admin.promoted_via_cli"
	if !admin {
		action = "admin.demoted_via_cli"
		// End existing sessions so access tokens stop being refreshed.
		_, _ = d.Exec(`UPDATE refresh_tokens t JOIN users u ON u.id = t.user_id SET t.revoked_at = UTC_TIMESTAMP() WHERE u.email = ? AND t.revoked_at IS NULL`, e)
	}
	_, _ = d.Exec(`INSERT INTO audit_logs (actor_id, action, target, ip, meta) VALUES (NULL, ?, ?, 'cli', '{}')`, action, e)
	fmt.Printf("%s: %s\n", action, e)
	return nil
}
