package service

import (
	"context"
	"testing"
	"time"

	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/repository"
)

type alertRuleRepoFake struct {
	created   *model.AlertRule
	createErr error
}

func (f *alertRuleRepoFake) Create(_ context.Context, rule *model.AlertRule) (*model.AlertRule, error) {
	f.created = rule
	if f.createErr != nil {
		return nil, f.createErr
	}
	return rule, nil
}
func (f *alertRuleRepoFake) List(context.Context, string, string) ([]model.AlertRule, error) {
	return []model.AlertRule{}, nil
}
func (f *alertRuleRepoFake) MatchingEvents(context.Context, []model.Violation) ([]model.AlertEvent, error) {
	return []model.AlertEvent{}, nil
}

type violationRepoFake struct {
	filters repository.ViolationFilters
}

func (f *violationRepoFake) ListHistory(_ context.Context, filters repository.ViolationFilters) ([]model.Violation, int, error) {
	f.filters = filters
	return []model.Violation{}, 0, nil
}

func TestAlertServiceConfigureValidationAndAllVehicleRule(t *testing.T) {
	rules := &alertRuleRepoFake{}
	manager := NewAlertService(rules, &violationRepoFake{}, nil)
	defer manager.Close()

	if _, err := manager.Configure(context.Background(), ConfigureAlertInput{EventType: "entry"}); err == nil {
		t.Fatal("expected missing geofence_id to fail validation")
	}
	if _, err := manager.Configure(context.Background(), ConfigureAlertInput{GeofenceID: "geo_1", EventType: "unknown"}); err == nil {
		t.Fatal("expected unsupported event_type to fail validation")
	}

	output, err := manager.Configure(context.Background(), ConfigureAlertInput{
		GeofenceID: " geo_1 ",
		EventType:  " both ",
	})
	if err != nil {
		t.Fatalf("expected all-vehicle rule to configure: %v", err)
	}
	if output.VehicleID != nil || rules.created.VehicleID != nil {
		t.Fatalf("expected nil vehicle_id for all-vehicle rule, got output=%v stored=%v", output.VehicleID, rules.created.VehicleID)
	}
	if output.Status != "active" || output.GeofenceID != "geo_1" || output.EventType != "both" {
		t.Fatalf("unexpected configure output: %+v", output)
	}
}

func TestAlertServiceMapsDuplicateRule(t *testing.T) {
	rules := &alertRuleRepoFake{createErr: apperror.ErrDuplicateAlertRule}
	manager := NewAlertService(rules, &violationRepoFake{}, nil)
	defer manager.Close()
	_, err := manager.Configure(context.Background(), ConfigureAlertInput{GeofenceID: "geo_1", EventType: "entry"})
	if err != apperror.ErrDuplicateAlertRule {
		t.Fatalf("expected duplicate rule error, got %v", err)
	}
}

func TestViolationHistoryDefaultsAndCapsLimit(t *testing.T) {
	repo := &violationRepoFake{}
	manager := NewAlertService(&alertRuleRepoFake{}, repo, nil)
	defer manager.Close()

	if _, err := manager.History(context.Background(), ViolationHistoryInput{}); err != nil {
		t.Fatalf("default history query failed: %v", err)
	}
	if repo.filters.Limit != 50 {
		t.Fatalf("expected default limit 50, got %d", repo.filters.Limit)
	}
	if _, err := manager.History(context.Background(), ViolationHistoryInput{Limit: 900}); err != nil {
		t.Fatalf("capped history query failed: %v", err)
	}
	if repo.filters.Limit != 500 {
		t.Fatalf("expected maximum limit 500, got %d", repo.filters.Limit)
	}
	if _, err := manager.History(context.Background(), ViolationHistoryInput{StartDate: "not-a-date"}); err == nil {
		t.Fatal("expected invalid start_date to fail validation")
	}
	if _, err := manager.History(context.Background(), ViolationHistoryInput{
		StartDate: time.Now().UTC().Format(time.RFC3339),
		EndDate:   time.Now().UTC().Add(-time.Hour).Format(time.RFC3339),
	}); err == nil {
		t.Fatal("expected reversed date range to fail validation")
	}
}
