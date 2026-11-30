// Package plans is the single source of truth for subscription tiers, their limits and
// how a workspace's effective plan is resolved.
package plans

import "time"

type ID string

const (
	Free       ID = "free"
	Pro        ID = "pro"
	Business   ID = "business"
	Enterprise ID = "enterprise"
)

// Unlimited marks a numeric limit with no cap.
const Unlimited = -1

type Feature string

const (
	FeatureInvoices        Feature = "invoices"      // invoice summary grouped by client
	FeatureSavedReports    Feature = "saved_reports" // saved report filters
	FeatureApprovals       Feature = "approvals"     // timesheet approvals
	FeatureCustomRoles     Feature = "custom_roles"  // admin / viewer roles
	FeatureAuditLog        Feature = "audit_log"     // workspace audit log
	FeatureGuestAccess     Feature = "guest_access"  // viewer (guest) members
	FeaturePrioritySupport Feature = "priority_support"
)

type Plan struct {
	ID            ID        `json:"id"`
	Name          string    `json:"name"`
	Tagline       string    `json:"tagline"`
	PriceCents    int       `json:"priceCents"` // per user per month; -1 = contact sales
	MaxMembers    int       `json:"maxMembers"`
	MaxProjects   int       `json:"maxProjects"`
	MaxClients    int       `json:"maxClients"`
	MaxWorkspaces int       `json:"maxWorkspaces"`
	HistoryDays   int       `json:"historyDays"`
	MaxUploadMB   int       `json:"maxUploadMb"`
	Features      []Feature `json:"features"`
	Highlights    []string  `json:"highlights"`
	Rank          int       `json:"rank"`
}

func (p Plan) Has(f Feature) bool {
	for _, x := range p.Features {
		if x == f {
			return true
		}
	}
	return false
}

var catalog = map[ID]Plan{
	Free: {
		ID: Free, Name: "Free", Tagline: "For freelancers and small crews, free forever.",
		PriceCents: 0, MaxMembers: 5, MaxProjects: 10, MaxClients: 5, MaxWorkspaces: 1, HistoryDays: 90, MaxUploadMB: 10,
		Features: nil, Rank: 0,
		Highlights: []string{
			"Up to 5 members & 10 projects",
			"Unlimited boards, tasks & timers",
			"Pomodoro focus mode, calendar & timesheet",
			"Day Ring, Time River & ⌘K palette",
			"90 days of reports + CSV/PDF export",
			"File & image attachments (10 MB each)",
			"Project hourly rates & estimates vs. actuals",
		},
	},
	Pro: {
		ID: Pro, Name: "Pro", Tagline: "For growing teams that bill their time.",
		PriceCents: 900, MaxMembers: 25, MaxProjects: Unlimited, MaxClients: Unlimited, MaxWorkspaces: 3, HistoryDays: 730, MaxUploadMB: 50,
		Features: []Feature{FeatureInvoices, FeatureSavedReports}, Rank: 1,
		Highlights: []string{
			"Everything in Free",
			"Up to 25 members, unlimited projects & clients",
			"Invoice summaries by client",
			"Saved report filters",
			"2 years of report history",
			"Up to 3 workspaces",
			"50 MB attachments",
		},
	},
	Business: {
		ID: Business, Name: "Business", Tagline: "For companies that need control.",
		PriceCents: 1900, MaxMembers: Unlimited, MaxProjects: Unlimited, MaxClients: Unlimited, MaxWorkspaces: Unlimited, HistoryDays: Unlimited, MaxUploadMB: 100,
		Features: []Feature{FeatureInvoices, FeatureSavedReports, FeatureApprovals, FeatureCustomRoles, FeatureAuditLog, FeatureGuestAccess}, Rank: 2,
		Highlights: []string{
			"Everything in Pro",
			"Unlimited members & history",
			"Timesheet approvals",
			"Admin & guest (viewer) roles",
			"Workspace audit log",
		},
	},
	Enterprise: {
		ID: Enterprise, Name: "Enterprise", Tagline: "For large organisations with custom needs.",
		PriceCents: -1, MaxMembers: Unlimited, MaxProjects: Unlimited, MaxClients: Unlimited, MaxWorkspaces: Unlimited, HistoryDays: Unlimited, MaxUploadMB: 250,
		Features: []Feature{FeatureInvoices, FeatureSavedReports, FeatureApprovals, FeatureCustomRoles, FeatureAuditLog, FeatureGuestAccess, FeaturePrioritySupport}, Rank: 3,
		Highlights: []string{
			"Everything in Business",
			"Priority support & SLA",
			"Dedicated onboarding",
			"Custom contracts & invoicing",
		},
	},
}

// Order lists plans from cheapest to most expensive.
var Order = []ID{Free, Pro, Business, Enterprise}

func Get(id ID) (Plan, bool) {
	p, ok := catalog[id]
	return p, ok
}

func MustGet(id ID) Plan {
	if p, ok := catalog[id]; ok {
		return p
	}
	return catalog[Free]
}

func All() []Plan {
	out := make([]Plan, 0, len(Order))
	for _, id := range Order {
		out = append(out, catalog[id])
	}
	return out
}

func Valid(id string) bool {
	_, ok := catalog[ID(id)]
	return ok
}

// Within reports whether current+1 still fits under limit.
func Within(limit, current int) bool {
	return limit == Unlimited || current < limit
}

// Grant is an admin-issued complimentary plan.
type Grant struct {
	ID        int64
	Plan      ID
	ExpiresAt *time.Time
	RevokedAt *time.Time
	CreatedAt time.Time
}

func (g Grant) Active(now time.Time) bool {
	if g.RevokedAt != nil {
		return false
	}
	return g.ExpiresAt == nil || g.ExpiresAt.After(now)
}

// Subscription is a paid (mock checkout) subscription.
type Subscription struct {
	Plan      ID
	Status    string
	PeriodEnd time.Time
}

func (s Subscription) Active(now time.Time) bool {
	return s.Status == "active" && s.PeriodEnd.After(now)
}

type Source string

const (
	SourceFree         Source = "free"
	SourceSubscription Source = "subscription"
	SourceGrant        Source = "admin_grant"
)

// Resolve picks the effective plan: the highest-ranked active admin grant wins,
// then an active paid subscription, otherwise Free.
func Resolve(grants []Grant, sub *Subscription, now time.Time) (Plan, Source, *Grant) {
	var best *Grant
	for i := range grants {
		g := grants[i]
		if !g.Active(now) || !Valid(string(g.Plan)) {
			continue
		}
		if best == nil || catalog[g.Plan].Rank > catalog[best.Plan].Rank {
			best = &grants[i]
		}
	}
	if best != nil {
		return catalog[best.Plan], SourceGrant, best
	}
	if sub != nil && sub.Active(now) && Valid(string(sub.Plan)) {
		return catalog[sub.Plan], SourceSubscription, nil
	}
	return catalog[Free], SourceFree, nil
}
