package repository_test

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/id"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/repository"
	"mapup-geofencing/internal/service"
)

type checkingPublisher struct {
	pool   *pgxpool.Pool
	checks chan bool
	events chan model.AlertEvent
}

// Publish checks that the durable violation row exists before dispatch reaches the publisher.
func (p *checkingPublisher) Publish(event model.AlertEvent) bool {
	var count int
	err := p.pool.QueryRow(context.Background(), `
		SELECT count(*) FROM violations v
		JOIN vehicles vh ON vh.id = v.vehicle_id
		JOIN geofences g ON g.id = v.geofence_id
		WHERE vh.id = $1 AND g.id = $2 AND v.event_type = $3 AND v.timestamp = $4
	`, event.Vehicle.VehicleID, event.Geofence.GeofenceID, event.EventType, event.Timestamp).Scan(&count)
	p.checks <- err == nil && count > 0
	p.events <- event
	return true
}

func TestAlertAndViolationIntegration(t *testing.T) {
	pool := setupTestDB(t)
	if pool == nil {
		return
	}
	t.Cleanup(pool.Close)
	ctx := context.Background()

	vehicleID := id.NewVehicleID()
	otherVehicleID := id.NewVehicleID()
	transitionVehicleID := id.NewVehicleID()
	geofenceID := id.NewGeofenceID()
	otherGeofenceID := id.NewGeofenceID()
	transitionSourceGeofenceID := id.NewGeofenceID()
	transitionGeofenceID := id.NewGeofenceID()
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		for _, vehicleID := range []string{vehicleID, otherVehicleID, transitionVehicleID} {
			if _, err := pool.Exec(cleanupCtx, "DELETE FROM vehicles WHERE id = $1", vehicleID); err != nil {
				t.Errorf("failed to clean up integration vehicle %s: %v", vehicleID, err)
			}
		}
		for _, geofenceID := range []string{geofenceID, otherGeofenceID, transitionSourceGeofenceID, transitionGeofenceID} {
			if _, err := pool.Exec(cleanupCtx, "DELETE FROM geofences WHERE id = $1", geofenceID); err != nil {
				t.Errorf("failed to clean up integration geofence %s: %v", geofenceID, err)
			}
		}
	})

	vehicleRepo := repository.NewVehicleRepository(pool)
	geofenceRepo := repository.NewGeofenceRepository(pool)
	for _, vehicle := range []*model.Vehicle{
		{ID: vehicleID, VehicleNumber: "TEST-ALERT-" + vehicleID, DriverName: "Alert Test Driver", VehicleType: "truck", Phone: "+10000000001", Status: model.VehicleStatusActive},
		{ID: otherVehicleID, VehicleNumber: "TEST-ALERT-" + otherVehicleID, DriverName: "Other Test Driver", VehicleType: "van", Phone: "+10000000002", Status: model.VehicleStatusActive},
		{ID: transitionVehicleID, VehicleNumber: "TEST-TRANSITION-" + transitionVehicleID, DriverName: "Transition Test Driver", VehicleType: "van", Phone: "+10000000003", Status: model.VehicleStatusActive},
	} {
		if err := vehicleRepo.Create(ctx, vehicle); err != nil {
			t.Fatalf("failed to create integration vehicle: %v", err)
		}
	}
	for _, geofence := range []*model.Geofence{
		{ID: geofenceID, Name: "Alert Test Zone " + geofenceID, Description: "test fixture " + geofenceID, Category: model.CategoryRestrictedZone,
			Coordinates: [][]float64{{0, 0}, {2, 0}, {2, 2}, {0, 2}, {0, 0}}},
		{ID: otherGeofenceID, Name: "Other Alert Test Zone " + otherGeofenceID, Description: "test fixture " + otherGeofenceID, Category: model.CategoryDeliveryZone,
			Coordinates: [][]float64{{10, 10}, {12, 10}, {12, 12}, {10, 12}, {10, 10}}},
		{ID: transitionSourceGeofenceID, Name: "Transition Source Zone " + transitionSourceGeofenceID, Description: "isolated transition fixture A", Category: model.CategoryRestrictedZone,
			Coordinates: [][]float64{{40, -102}, {42, -102}, {42, -100}, {40, -100}, {40, -102}}},
		{ID: transitionGeofenceID, Name: "Transition Destination Zone " + transitionGeofenceID, Description: "isolated overlapping transition fixture B", Category: model.CategoryDeliveryZone,
			Coordinates: [][]float64{{41, -101}, {43, -101}, {43, -99}, {41, -99}, {41, -101}}},
	} {
		if err := geofenceRepo.Create(ctx, geofence); err != nil {
			t.Fatalf("failed to create integration geofence: %v", err)
		}
	}

	alertRepo := repository.NewAlertRepository(pool)
	globalEntry := &model.AlertRule{ID: id.NewAlertID(), GeofenceID: geofenceID, EventType: "entry", Status: "active", CreatedAt: time.Now().UTC()}
	specificBoth := &model.AlertRule{ID: id.NewAlertID(), GeofenceID: geofenceID, VehicleID: &vehicleID, EventType: "both", Status: "active", CreatedAt: time.Now().UTC()}
	createdRule, err := alertRepo.Create(ctx, globalEntry)
	if err != nil {
		t.Fatalf("failed to create all-vehicle alert rule: %v", err)
	}
	if createdRule.GeofenceName == "" || createdRule.CreatedAt.IsZero() || createdRule.VehicleID != nil || createdRule.VehicleNumber != nil {
		t.Fatalf("alert create did not return its canonical joined rule data: %+v", createdRule)
	}
	if _, err := alertRepo.Create(ctx, specificBoth); err != nil {
		t.Fatalf("failed to create vehicle alert rule: %v", err)
	}
	for _, rule := range []*model.AlertRule{
		{ID: id.NewAlertID(), GeofenceID: transitionSourceGeofenceID, VehicleID: &transitionVehicleID, EventType: "exit", Status: "active", CreatedAt: time.Now().UTC()},
		{ID: id.NewAlertID(), GeofenceID: transitionGeofenceID, VehicleID: &transitionVehicleID, EventType: "entry", Status: "active", CreatedAt: time.Now().UTC()},
	} {
		if _, err := alertRepo.Create(ctx, rule); err != nil {
			t.Fatalf("failed to create direct-transition alert rule: %v", err)
		}
	}
	duplicate := &model.AlertRule{ID: id.NewAlertID(), GeofenceID: geofenceID, EventType: "entry", Status: "active", CreatedAt: time.Now().UTC()}
	if _, err := alertRepo.Create(ctx, duplicate); err != apperror.ErrDuplicateAlertRule {
		t.Fatalf("expected duplicate rule conflict, got %v", err)
	}
	missing := &model.AlertRule{ID: id.NewAlertID(), GeofenceID: "geo_missing", EventType: "entry", Status: "active", CreatedAt: time.Now().UTC()}
	if _, err := alertRepo.Create(ctx, missing); err != apperror.ErrNotFound {
		t.Fatalf("expected missing geofence reference error, got %v", err)
	}

	filteredRules, err := alertRepo.List(ctx, geofenceID, vehicleID)
	if err != nil {
		t.Fatalf("failed to list alert rules with filters: %v", err)
	}
	if len(filteredRules) != 2 {
		t.Fatalf("expected vehicle filter to include its specific and all-vehicle rules, got %d", len(filteredRules))
	}
	var foundGlobal bool
	for _, rule := range filteredRules {
		if rule.VehicleID == nil {
			foundGlobal = true
			if rule.VehicleNumber != nil {
				t.Fatalf("all-vehicle rule unexpectedly has a vehicle number: %+v", rule)
			}
		}
	}
	if !foundGlobal {
		t.Fatal("expected the all-vehicle rule to be represented with null vehicle_id")
	}

	checks := make(chan bool, 4)
	events := make(chan model.AlertEvent, 4)
	publisher := &checkingPublisher{pool: pool, checks: checks, events: events}
	violationRepo := repository.NewViolationRepository(pool)
	manager := service.NewAlertService(alertRepo, violationRepo, publisher)
	t.Cleanup(manager.Close)
	locationRepo := repository.NewLocationRepository(pool)
	locationService := service.NewLocationService(locationRepo, manager)
	// Keep every derived GPS event timestamp in the past, including the later
	// direct-transition updates, so these fixtures exercise location logic rather
	// than the API's future-timestamp validation.
	baseTime := time.Now().UTC().Add(-15 * time.Minute).Truncate(time.Second)

	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: vehicleID, Latitude: 5, Longitude: 5, Timestamp: baseTime.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to establish baseline outside geofence: %v", err)
	}
	entryTime := baseTime.Add(time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: vehicleID, Latitude: 1, Longitude: 1, Timestamp: entryTime.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to enter geofence: %v", err)
	}
	entryEvent := receiveAlertEvent(t, events)
	if entryEvent.EventType != "entry" || entryEvent.Geofence.GeofenceID != geofenceID || entryEvent.Vehicle.VehicleID != vehicleID {
		t.Fatalf("unexpected entry alert message: %+v", entryEvent)
	}
	if !receivePersistenceCheck(t, checks) {
		t.Fatal("entry alert was published before its violation was persisted")
	}

	exitTime := entryTime.Add(time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: vehicleID, Latitude: 5, Longitude: 5, Timestamp: exitTime.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to exit geofence: %v", err)
	}
	exitEvent := receiveAlertEvent(t, events)
	if exitEvent.EventType != "exit" {
		t.Fatalf("expected exit alert, got %+v", exitEvent)
	}
	if !receivePersistenceCheck(t, checks) {
		t.Fatal("exit alert was published before its violation was persisted")
	}

	// The direct-transition fixture is deliberately isolated from the other test
	// polygons: the original fixtures are around (0, 0) and (10, 10); this
	// isolated pair is around (41, -101). Each endpoint belongs to exactly one.
	transitionBase := baseTime.Add(2 * time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: transitionVehicleID, Latitude: 40.5, Longitude: -101.5, Timestamp: transitionBase.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to establish direct-transition baseline: %v", err)
	}
	transitionAt := transitionBase.Add(time.Minute)
	transitionResult, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: transitionVehicleID, Latitude: 42.5, Longitude: -99.5, Timestamp: transitionAt.Format(time.RFC3339)})
	if err != nil {
		t.Fatalf("failed to update location across geofences: %v", err)
	}
	if len(transitionResult.Violations) != 2 {
		t.Fatalf("expected exit-A and entry-B violations, got %+v", transitionResult.Violations)
	}
	var sawExitA, sawEntryB bool
	for _, violation := range transitionResult.Violations {
		sawExitA = sawExitA || (violation.GeofenceID == transitionSourceGeofenceID && violation.EventType == model.EventTypeExit)
		sawEntryB = sawEntryB || (violation.GeofenceID == transitionGeofenceID && violation.EventType == model.EventTypeEntry)
	}
	if !sawExitA || !sawEntryB {
		t.Fatalf("expected exit-A and entry-B violations, got %+v", transitionResult.Violations)
	}
	for range 2 {
		event := receiveAlertEvent(t, events)
		if event.Vehicle.VehicleID != transitionVehicleID ||
			!((event.Geofence.GeofenceID == transitionSourceGeofenceID && event.EventType == "exit") || (event.Geofence.GeofenceID == transitionGeofenceID && event.EventType == "entry")) {
			t.Fatalf("unexpected direct-transition alert: %+v", event)
		}
		if !receivePersistenceCheck(t, checks) {
			t.Fatalf("direct-transition alert %s/%s was published before persistence", event.Geofence.GeofenceID, event.EventType)
		}
	}

	// A transition without a matching rule remains durable history but is not pushed.
	otherBase := baseTime.Add(2 * time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: otherVehicleID, Latitude: 5, Longitude: 5, Timestamp: otherBase.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to establish second vehicle baseline: %v", err)
	}
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: otherVehicleID, Latitude: 11, Longitude: 11, Timestamp: otherBase.Add(time.Minute).Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to enter unconfigured geofence: %v", err)
	}
	select {
	case event := <-events:
		t.Fatalf("unmatched transition should not be published, got %+v", event)
	case <-time.After(100 * time.Millisecond):
	}

	// Add enough persisted rows to verify total_count, default limit and cap behavior.
	insertTx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("failed to begin history fixture transaction: %v", err)
	}
	historyStart := time.Now().UTC().Add(time.Hour).Truncate(time.Second)
	for i := 0; i < 501; i++ {
		_, err := insertTx.Exec(ctx, `
			INSERT INTO violations (id, vehicle_id, geofence_id, event_type, latitude, longitude, timestamp)
			VALUES ($1, $2, $3, 'entry', 1, 1, $4)
		`, id.NewViolationID(), vehicleID, geofenceID, historyStart.Add(time.Duration(i)*time.Second))
		if err != nil {
			_ = insertTx.Rollback(ctx)
			t.Fatalf("failed to insert history fixture %d: %v", i, err)
		}
	}
	if err := insertTx.Commit(ctx); err != nil {
		t.Fatalf("failed to commit history fixtures: %v", err)
	}

	defaultPage, total, err := violationRepo.ListHistory(ctx, repository.ViolationFilters{VehicleID: vehicleID, GeofenceID: geofenceID, Limit: 50})
	if err != nil || len(defaultPage) != 50 || total != 503 {
		t.Fatalf("expected default page 50 and total 503, got page=%d total=%d err=%v", len(defaultPage), total, err)
	}
	maxPage, cappedTotal, err := violationRepo.ListHistory(ctx, repository.ViolationFilters{
		VehicleID: vehicleID, GeofenceID: geofenceID,
		StartDate: &historyStart, EndDate: timePointer(historyStart.Add(500 * time.Second)), Limit: 500,
	})
	if err != nil || len(maxPage) != 500 || cappedTotal != 501 {
		t.Fatalf("expected max page 500 and date-filtered total 501, got page=%d total=%d err=%v", len(maxPage), cappedTotal, err)
	}
	otherGeoRows, otherTotal, err := violationRepo.ListHistory(ctx, repository.ViolationFilters{GeofenceID: otherGeofenceID, Limit: 50})
	if err != nil || len(otherGeoRows) != 1 || otherTotal != 1 {
		t.Fatalf("geofence filter did not return its single event: rows=%d total=%d err=%v", len(otherGeoRows), otherTotal, err)
	}
	otherVehicleRows, otherVehicleTotal, err := violationRepo.ListHistory(ctx, repository.ViolationFilters{VehicleID: otherVehicleID, Limit: 50})
	if err != nil || len(otherVehicleRows) != 1 || otherVehicleTotal != 1 {
		t.Fatalf("vehicle filter did not return its single event: rows=%d total=%d err=%v", len(otherVehicleRows), otherVehicleTotal, err)
	}
	if len(maxPage) > 0 && (maxPage[0].VehicleNumber == "" || maxPage[0].GeofenceName == "") {
		t.Fatalf("history rows did not include joined names: %+v", maxPage[0])
	}
}

func receiveAlertEvent(t *testing.T, events <-chan model.AlertEvent) model.AlertEvent {
	t.Helper()
	select {
	case event := <-events:
		return event
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for matching alert event")
		return model.AlertEvent{}
	}
}

func receivePersistenceCheck(t *testing.T, checks <-chan bool) bool {
	t.Helper()
	select {
	case persisted := <-checks:
		return persisted
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for persistence check")
		return false
	}
}

func timePointer(value time.Time) *time.Time { return &value }
