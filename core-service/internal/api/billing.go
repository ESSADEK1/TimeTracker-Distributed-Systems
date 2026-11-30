package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"timetracker/internal/httpx"
	"timetracker/internal/plans"
)

// effectivePlan loads grants and the subscription for a workspace and resolves its plan.
func (s *Server) effectivePlan(ctx context.Context, wsID int64) (plans.Plan, plans.Source, *plans.Grant, *plans.Subscription, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id, plan, expires_at, revoked_at, created_at FROM plan_grants
		WHERE workspace_id = ? AND revoked_at IS NULL`, wsID)
	if err != nil {
		return plans.Plan{}, "", nil, nil, err
	}
	var grants []plans.Grant
	for rows.Next() {
		var g plans.Grant
		var plan string
		var exp, rev sql.NullTime
		if err := rows.Scan(&g.ID, &plan, &exp, &rev, &g.CreatedAt); err != nil {
			rows.Close()
			return plans.Plan{}, "", nil, nil, err
		}
		g.Plan = plans.ID(plan)
		if exp.Valid {
			g.ExpiresAt = &exp.Time
		}
		if rev.Valid {
			g.RevokedAt = &rev.Time
		}
		grants = append(grants, g)
	}
	rows.Close()

	var sub *plans.Subscription
	var plan, status string
	var periodEnd time.Time
	err = s.DB.QueryRowContext(ctx, `SELECT plan, status, period_end FROM subscriptions WHERE workspace_id = ?`, wsID).Scan(&plan, &status, &periodEnd)
	if err == nil {
		sub = &plans.Subscription{Plan: plans.ID(plan), Status: status, PeriodEnd: periodEnd}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return plans.Plan{}, "", nil, nil, err
	}
	p, src, g := plans.Resolve(grants, sub, s.Now())
	return p, src, g, sub, nil
}

type usage struct {
	Members    int `json:"members"`
	Projects   int `json:"projects"`
	Clients    int `json:"clients"`
	Workspaces int `json:"workspaces"`
}

func (s *Server) workspaceUsage(ctx context.Context, ws *Workspace) (usage, error) {
	var u usage
	err := s.DB.QueryRowContext(ctx, `SELECT
		(SELECT COUNT(*) FROM workspace_members WHERE workspace_id = ?) +
		(SELECT COUNT(*) FROM invites WHERE workspace_id = ? AND accepted_at IS NULL AND expires_at > ?),
		(SELECT COUNT(*) FROM projects WHERE workspace_id = ? AND archived = 0),
		(SELECT COUNT(*) FROM clients WHERE workspace_id = ?),
		(SELECT COUNT(*) FROM workspaces WHERE owner_id = ?)`,
		ws.ID, ws.ID, s.Now(), ws.ID, ws.ID, ws.OwnerID).Scan(&u.Members, &u.Projects, &u.Clients, &u.Workspaces)
	return u, err
}

type limitKind string

const (
	limitMembers  limitKind = "members"
	limitProjects limitKind = "projects"
	limitClients  limitKind = "clients"
)

// checkLimit returns 402 upgrade_required when adding one more item would exceed the plan.
func (s *Server) checkLimit(r *http.Request, kind limitKind) error {
	ws := wsFrom(r)
	u, err := s.workspaceUsage(r.Context(), ws)
	if err != nil {
		return err
	}
	var limit, current int
	switch kind {
	case limitMembers:
		limit, current = ws.Plan.MaxMembers, u.Members
	case limitProjects:
		limit, current = ws.Plan.MaxProjects, u.Projects
	case limitClients:
		limit, current = ws.Plan.MaxClients, u.Clients
	}
	if !plans.Within(limit, current) {
		return httpx.UpgradeRequired(fmt.Sprintf("Your %s plan allows up to %d %s. Upgrade to add more.", ws.Plan.Name, limit, kind), string(kind))
	}
	return nil
}

func requireFeature(r *http.Request, f plans.Feature, label string) error {
	ws := wsFrom(r)
	if !ws.Plan.Has(f) {
		return httpx.UpgradeRequired(label+" is not included in the "+ws.Plan.Name+" plan.", string(f))
	}
	return nil
}

// historyStart is the earliest date reports may cover on the current plan.
func (s *Server) historyStart(ws *Workspace) *time.Time {
	if ws.Plan.HistoryDays == plans.Unlimited {
		return nil
	}
	t := s.Now().AddDate(0, 0, -ws.Plan.HistoryDays).Truncate(24 * time.Hour)
	return &t
}

func (s *Server) listPlans(w http.ResponseWriter, _ *http.Request) {
	httpx.OK(w, map[string]any{"plans": plans.All()})
}

func (s *Server) getBilling(w http.ResponseWriter, r *http.Request) error {
	ws := wsFrom(r)
	u, err := s.workspaceUsage(r.Context(), ws)
	if err != nil {
		return err
	}
	resp := map[string]any{
		"plan":       ws.Plan,
		"planSource": ws.PlanSource,
		"usage":      u,
		"plans":      plans.All(),
		"canManage":  ws.Role == "owner",
	}
	if ws.Grant != nil {
		resp["grant"] = map[string]any{"plan": ws.Grant.Plan, "expiresAt": ws.Grant.ExpiresAt, "since": ws.Grant.CreatedAt}
	}
	var sub struct {
		Plan      string    `json:"plan"`
		Status    string    `json:"status"`
		Seats     int       `json:"seats"`
		PeriodEnd time.Time `json:"periodEnd"`
		CardLast4 *string   `json:"cardLast4"`
	}
	var last4 sql.NullString
	err = s.DB.QueryRowContext(r.Context(), `SELECT plan, status, seats, period_end, card_last4 FROM subscriptions WHERE workspace_id = ?`, ws.ID).
		Scan(&sub.Plan, &sub.Status, &sub.Seats, &sub.PeriodEnd, &last4)
	if err == nil {
		if last4.Valid {
			sub.CardLast4 = &last4.String
		}
		resp["subscription"] = sub
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	httpx.OK(w, resp)
	return nil
}

func luhnValid(num string) bool {
	if len(num) < 12 || len(num) > 19 {
		return false
	}
	sum, alt := 0, false
	for i := len(num) - 1; i >= 0; i-- {
		d := int(num[i] - '0')
		if d < 0 || d > 9 {
			return false
		}
		if alt {
			d *= 2
			if d > 9 {
				d -= 9
			}
		}
		sum += d
		alt = !alt
	}
	return sum%10 == 0
}

// checkout is a mock payment flow. Card data is validated for shape only and never
// stored, except the last four digits for display.
func (s *Server) checkout(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "owner"); err != nil {
		return httpx.E(http.StatusForbidden, "forbidden", "Only the workspace owner can change the plan")
	}
	var in struct {
		Plan       string `json:"plan"`
		Seats      int    `json:"seats"`
		CardName   string `json:"cardName"`
		CardNumber string `json:"cardNumber"`
		Expiry     string `json:"expiry"`
		CVC        string `json:"cvc"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Plan != string(plans.Pro) && in.Plan != string(plans.Business) {
		return httpx.BadRequest("Choose Pro or Business. Enterprise is arranged with our sales team.")
	}
	ws := wsFrom(r)
	u, err := s.workspaceUsage(r.Context(), ws)
	if err != nil {
		return err
	}
	target := plans.MustGet(plans.ID(in.Plan))
	if in.Seats < u.Members {
		in.Seats = u.Members
	}
	if target.MaxMembers != plans.Unlimited && in.Seats > target.MaxMembers {
		return httpx.BadRequest(fmt.Sprintf("%s supports up to %d seats", target.Name, target.MaxMembers))
	}
	num := strings.ReplaceAll(strings.ReplaceAll(in.CardNumber, " ", ""), "-", "")
	if httpx.Trim(in.CardName) == "" {
		return httpx.BadRequest("Name on card is required")
	}
	if !luhnValid(num) {
		return httpx.BadRequest("Card number is invalid (use 4242 4242 4242 4242 for the demo)")
	}
	if !validExpiry(in.Expiry, s.Now()) {
		return httpx.BadRequest("Card expiry is invalid or in the past (MM/YY)")
	}
	if l := len(in.CVC); l < 3 || l > 4 || strings.Trim(in.CVC, "0123456789") != "" {
		return httpx.BadRequest("CVC is invalid")
	}
	periodEnd := s.Now().AddDate(0, 1, 0)
	_, err = s.DB.ExecContext(r.Context(), `INSERT INTO subscriptions (workspace_id, plan, status, seats, period_end, card_last4, source)
		VALUES (?, ?, 'active', ?, ?, ?, 'checkout')
		ON DUPLICATE KEY UPDATE plan = VALUES(plan), status = 'active', seats = VALUES(seats), period_end = VALUES(period_end),
		card_last4 = VALUES(card_last4), source = 'checkout'`, ws.ID, in.Plan, in.Seats, periodEnd, num[len(num)-4:])
	if err != nil {
		return err
	}
	s.audit(r, userFrom(r).ID, &ws.ID, "billing.checkout", in.Plan, fmt.Sprintf(`{"seats":%d}`, in.Seats))
	httpx.OK(w, map[string]any{"ok": true, "plan": target, "periodEnd": periodEnd})
	return nil
}

func validExpiry(exp string, now time.Time) bool {
	mm, yy, ok := strings.Cut(strings.ReplaceAll(exp, " ", ""), "/")
	if !ok {
		return false
	}
	m, err1 := strconv.Atoi(mm)
	y, err2 := strconv.Atoi(yy)
	if err1 != nil || err2 != nil || m < 1 || m > 12 {
		return false
	}
	if y < 100 {
		y += 2000
	}
	// Valid through the last day of the expiry month.
	end := time.Date(y, time.Month(m)+1, 1, 0, 0, 0, 0, time.UTC)
	return end.After(now) && y < now.Year()+20
}

func (s *Server) cancelSubscription(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "owner"); err != nil {
		return httpx.E(http.StatusForbidden, "forbidden", "Only the workspace owner can change the plan")
	}
	ws := wsFrom(r)
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE subscriptions SET status = 'canceled' WHERE workspace_id = ?`, ws.ID); err != nil {
		return err
	}
	s.audit(r, userFrom(r).ID, &ws.ID, "billing.cancel", "", "")
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) contactSales(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	var in struct {
		Message string `json:"message"`
		Seats   int    `json:"seats"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if len(in.Message) > 2000 {
		return httpx.BadRequest("Message is too long")
	}
	ws := wsFrom(r)
	s.audit(r, userFrom(r).ID, &ws.ID, "billing.contact_sales", "enterprise", jsonString(map[string]any{"message": in.Message, "seats": in.Seats}))
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}
