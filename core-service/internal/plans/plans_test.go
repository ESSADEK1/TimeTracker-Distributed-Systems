package plans

import (
	"testing"
	"time"
)

func ptr(t time.Time) *time.Time { return &t }

func TestResolveDefaultsToFree(t *testing.T) {
	p, src, _ := Resolve(nil, nil, time.Now())
	if p.ID != Free || src != SourceFree {
		t.Fatalf("got %s/%s, want free/free", p.ID, src)
	}
}

func TestResolveSubscription(t *testing.T) {
	now := time.Now()
	p, src, _ := Resolve(nil, &Subscription{Plan: Pro, Status: "active", PeriodEnd: now.Add(time.Hour)}, now)
	if p.ID != Pro || src != SourceSubscription {
		t.Fatalf("got %s/%s", p.ID, src)
	}
	p, _, _ = Resolve(nil, &Subscription{Plan: Pro, Status: "active", PeriodEnd: now.Add(-time.Hour)}, now)
	if p.ID != Free {
		t.Fatalf("expired subscription should fall back to free, got %s", p.ID)
	}
	p, _, _ = Resolve(nil, &Subscription{Plan: Pro, Status: "canceled", PeriodEnd: now.Add(time.Hour)}, now)
	if p.ID != Free {
		t.Fatalf("canceled subscription should fall back to free, got %s", p.ID)
	}
}

func TestResolveGrantBeatsSubscription(t *testing.T) {
	now := time.Now()
	grants := []Grant{{ID: 1, Plan: Business}}
	p, src, g := Resolve(grants, &Subscription{Plan: Pro, Status: "active", PeriodEnd: now.Add(time.Hour)}, now)
	if p.ID != Business || src != SourceGrant || g == nil || g.ID != 1 {
		t.Fatalf("got %s/%s", p.ID, src)
	}
}

func TestResolveIgnoresExpiredRevokedAndUnknownGrants(t *testing.T) {
	now := time.Now()
	grants := []Grant{
		{ID: 1, Plan: Enterprise, ExpiresAt: ptr(now.Add(-time.Minute))},
		{ID: 2, Plan: Enterprise, RevokedAt: ptr(now.Add(-time.Minute))},
		{ID: 3, Plan: "platinum"},
		{ID: 4, Plan: Pro, ExpiresAt: ptr(now.Add(time.Hour))},
	}
	p, src, g := Resolve(grants, nil, now)
	if p.ID != Pro || src != SourceGrant || g.ID != 4 {
		t.Fatalf("got %s/%s", p.ID, src)
	}
}

func TestResolvePicksHighestGrant(t *testing.T) {
	grants := []Grant{{ID: 1, Plan: Pro}, {ID: 2, Plan: Enterprise}, {ID: 3, Plan: Business}}
	p, _, g := Resolve(grants, nil, time.Now())
	if p.ID != Enterprise || g.ID != 2 {
		t.Fatalf("got %s", p.ID)
	}
}

func TestWithin(t *testing.T) {
	free := MustGet(Free)
	if !Within(free.MaxProjects, 9) {
		t.Fatal("10th project should be allowed on free")
	}
	if Within(free.MaxProjects, 10) {
		t.Fatal("11th project should be blocked on free")
	}
	if !Within(MustGet(Pro).MaxProjects, 100000) {
		t.Fatal("pro projects are unlimited")
	}
}

func TestFeatureMatrix(t *testing.T) {
	if MustGet(Free).Has(FeatureInvoices) {
		t.Fatal("free must not have invoices")
	}
	if !MustGet(Pro).Has(FeatureInvoices) || MustGet(Pro).Has(FeatureApprovals) {
		t.Fatal("pro feature set wrong")
	}
	if !MustGet(Business).Has(FeatureAuditLog) {
		t.Fatal("business must have audit log")
	}
}
