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
	originLat, originLon := findIsolatedAlertFixtureOrigin(t, pool)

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
		{ID: geofenceID, Name: "Alert Test Zone " + geofenceID, Description: "test fixture " + geofenceID, Category: model.CategoryDeliveryZone,
			Coordinates: [][]float64{{originLat, originLon}, {originLat + 2, originLon}, {originLat + 2, originLon + 2}, {originLat, originLon + 2}, {originLat, originLon}}},
		{ID: otherGeofenceID, Name: "Other Alert Test Zone " + otherGeofenceID, Description: "test fixture " + otherGeofenceID, Category: model.CategoryDeliveryZone,
			Coordinates: [][]float64{{originLat + 10, originLon + 10}, {originLat + 12, originLon + 10}, {originLat + 12, originLon + 12}, {originLat + 10, originLon + 12}, {originLat + 10, originLon + 10}}},
		{ID: transitionSourceGeofenceID, Name: "Transition Source Zone " + transitionSourceGeofenceID, Description: "configured-rule transition fixture A", Category: model.CategoryDeliveryZone,
			Coordinates: [][]float64{{originLat + 20, originLon + 20}, {originLat + 22, originLon + 20}, {originLat + 22, originLon + 22}, {originLat + 20, originLon + 22}, {originLat + 20, originLon + 20}}},
		{ID: transitionGeofenceID, Name: "Transition Destination Zone " + transitionGeofenceID, Description: "isolated overlapping transition fixture B", Category: model.CategoryDeliveryZone,
			Coordinates: [][]float64{{originLat + 21, originLon + 21}, {originLat + 23, originLon + 21}, {originLat + 23, originLon + 23}, {originLat + 21, originLon + 23}, {originLat + 21, originLon + 21}}},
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

	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: vehicleID, Latitude: originLat + 5, Longitude: originLon + 5, Timestamp: baseTime.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to establish baseline outside geofence: %v", err)
	}
	entryTime := baseTime.Add(time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: vehicleID, Latitude: originLat + 1, Longitude: originLon + 1, Timestamp: entryTime.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to enter geofence: %v", err)
	}
	entryEvent := receiveAlertEvent(t, events)
	if entryEvent.EventType != "entry" || entryEvent.Geofence.GeofenceID != geofenceID || entryEvent.Vehicle.VehicleID != vehicleID {
		t.Fatalf("unexpected entry alert message: %+v", entryEvent)
	}
	if !receivePersistenceCheck(t, checks) {
		t.Fatal("entry alert was published before its violation was persisted")
	}

	// The all-vehicle entry rule must match another vehicle. For this vehicle,
	// both the global entry rule and specific `both` rule match, but only one
	// notification should be published for the resulting violation.
	otherBase := baseTime.Add(2 * time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: otherVehicleID, Latitude: originLat + 5, Longitude: originLon + 5, Timestamp: otherBase.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to establish second vehicle baseline: %v", err)
	}
	otherEntryTime := otherBase.Add(time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: otherVehicleID, Latitude: originLat + 1, Longitude: originLon + 1, Timestamp: otherEntryTime.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to enter configured geofence with second vehicle: %v", err)
	}
	allVehicleEvent := receiveAlertEvent(t, events)
	if allVehicleEvent.EventType != "entry" || allVehicleEvent.Geofence.GeofenceID != geofenceID || allVehicleEvent.Vehicle.VehicleID != otherVehicleID {
		t.Fatalf("all-vehicle entry rule did not produce the expected alert: %+v", allVehicleEvent)
	}
	if !receivePersistenceCheck(t, checks) {
		t.Fatal("all-vehicle entry alert was published before its violation was persisted")
	}

	exitTime := otherEntryTime.Add(time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: vehicleID, Latitude: originLat + 5, Longitude: originLon + 5, Timestamp: exitTime.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to exit geofence: %v", err)
	}
	exitEvent := receiveAlertEvent(t, events)
	if exitEvent.EventType != "exit" || exitEvent.Geofence.GeofenceID != geofenceID || exitEvent.Vehicle.VehicleID != vehicleID {
		t.Fatalf("expected exit alert, got %+v", exitEvent)
	}
	if !receivePersistenceCheck(t, checks) {
		t.Fatal("exit alert was published before its violation was persisted")
	}

	// The direct-transition fixture is isolated from the other fixture polygons.
	// Its source and destination overlap, while its endpoints each belong to one.
	transitionBase := baseTime.Add(2 * time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: transitionVehicleID, Latitude: originLat + 20.5, Longitude: originLon + 20.5, Timestamp: transitionBase.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to establish direct-transition baseline: %v", err)
	}
	transitionAt := transitionBase.Add(time.Minute)
	transitionResult, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: transitionVehicleID, Latitude: originLat + 22.5, Longitude: originLon + 22.5, Timestamp: transitionAt.Format(time.RFC3339)})
	if err != nil {
		t.Fatalf("failed to update location across geofences: %v", err)
	}
	if len(transitionResult.Violations) != 2 {
		t.Fatalf("expected exit-A and entry-B violations, got %+v", transitionResult.Violations)
	}
	var sawExitA, sawEntryB bool
	for _, violation := range transitionResult.Violations {
		if violation.GeofenceID == transitionSourceGeofenceID && violation.EventType == model.EventTypeExit {
			if sawExitA {
				t.Fatalf("direct transition generated duplicate exit-A violations: %+v", transitionResult.Violations)
			}
			sawExitA = true
		} else if violation.GeofenceID == transitionGeofenceID && violation.EventType == model.EventTypeEntry {
			if sawEntryB {
				t.Fatalf("direct transition generated duplicate entry-B violations: %+v", transitionResult.Violations)
			}
			sawEntryB = true
		} else {
			t.Fatalf("direct transition generated an unexpected violation: %+v", violation)
		}
	}
	if !sawExitA || !sawEntryB {
		t.Fatalf("expected exit-A and entry-B violations, got %+v", transitionResult.Violations)
	}
	transitionAlertCounts := map[string]int{}
	for range 2 {
		event := receiveAlertEvent(t, events)
		if event.Vehicle.VehicleID != transitionVehicleID ||
			!((event.Geofence.GeofenceID == transitionSourceGeofenceID && event.EventType == "exit") || (event.Geofence.GeofenceID == transitionGeofenceID && event.EventType == "entry")) {
			t.Fatalf("unexpected direct-transition alert: %+v", event)
		}
		if !receivePersistenceCheck(t, checks) {
			t.Fatalf("direct-transition alert %s/%s was published before persistence", event.Geofence.GeofenceID, event.EventType)
		}
		transitionAlertCounts[event.Geofence.GeofenceID+"/"+event.EventType]++
	}
	if transitionAlertCounts[transitionSourceGeofenceID+"/exit"] != 1 || transitionAlertCounts[transitionGeofenceID+"/entry"] != 1 {
		t.Fatalf("expected exactly one direct-transition alert per configured rule, got %+v", transitionAlertCounts)
	}

	// A transition without a matching rule remains durable history but is not pushed.
	otherOutsideTime := exitTime.Add(time.Minute)
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: otherVehicleID, Latitude: originLat + 5, Longitude: originLon + 5, Timestamp: otherOutsideTime.Format(time.RFC3339)}); err != nil {
		t.Fatalf("failed to move second vehicle outside configured geofence: %v", err)
	}
	if _, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{VehicleID: otherVehicleID, Latitude: originLat + 11, Longitude: originLon + 11, Timestamp: otherOutsideTime.Add(time.Minute).Format(time.RFC3339)}); err != nil {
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
	otherVehicleRows, otherVehicleTotal, err := violationRepo.ListHistory(ctx, repository.ViolationFilters{VehicleID: otherVehicleID, GeofenceID: otherGeofenceID, Limit: 50})
	if err != nil || len(otherVehicleRows) != 1 || otherVehicleTotal != 1 {
		t.Fatalf("vehicle filter did not return its single event: rows=%d total=%d err=%v", len(otherVehicleRows), otherVehicleTotal, err)
	}
	if len(maxPage) > 0 && (maxPage[0].VehicleNumber == "" || maxPage[0].GeofenceName == "") {
		t.Fatalf("history rows did not include joined names: %+v", maxPage[0])
	}
}

// findIsolatedAlertFixtureOrigin finds a small coordinate cluster whose test
// location points are outside all pre-existing geofences. This keeps the
// configured-rule test independent of developer-created geofences without
// deleting or modifying any shared database data.
func findIsolatedAlertFixtureOrigin(t *testing.T, pool *pgxpool.Pool) (float64, float64) {
	t.Helper()
	candidates := [][2]float64{
		{-60, -140}, {-40, -70}, {-20, 20}, {0, 100}, {25, -120},
		{45, 40}, {55, -20}, {-50, 120}, {10, -40}, {35, 130},
		{-30, 80}, {50, -100}, {5, 150}, {-10, -110}, {30, 0},
	}
	for _, candidate := range candidates {
		lat, lon := candidate[0], candidate[1]
		// These are all locations submitted by the test: the baseline/exit,
		// main and other zone entries, and both direct-transition endpoints.
		points := [][2]float64{
			{lat + 5, lon + 5}, {lat + 1, lon + 1}, {lat + 11, lon + 11},
			{lat + 20.5, lon + 20.5}, {lat + 22.5, lon + 22.5},
		}
		clear := true
		for _, point := range points {
			var covered bool
			if err := pool.QueryRow(context.Background(), `
				SELECT EXISTS (
					SELECT 1 FROM geofences
					WHERE ST_Covers(boundary, ST_SetSRID(ST_MakePoint($1, $2), 4326))
				)
			`, point[1], point[0]).Scan(&covered); err != nil {
				t.Fatalf("failed to check alert fixture isolation against existing geofences: %v", err)
			}
			if covered {
				clear = false
				break
			}
		}
		if clear {
			return lat, lon
		}
	}
	t.Fatalf("could not find an alert-test coordinate cluster outside existing geofences; no existing records were modified")
	return 0, 0
}

func TestRestrictedGeofenceAutomaticallyAlertsAllVehiclesIntegration(t *testing.T) {
	pool := setupTestDB(t)
	if pool == nil {
		return
	}
	t.Cleanup(pool.Close)
	ctx := context.Background()

	vehicleAID := id.NewVehicleID()
	vehicleBID := id.NewVehicleID()
	geofenceID := id.NewGeofenceID()
	vehicleRepo := repository.NewVehicleRepository(pool)
	geofenceRepo := repository.NewGeofenceRepository(pool)
	locationRepo := repository.NewLocationRepository(pool)
	alertRepo := repository.NewAlertRepository(pool)
	checks := make(chan bool, 8)
	events := make(chan model.AlertEvent, 8)
	manager := service.NewAlertService(alertRepo, repository.NewViolationRepository(pool), &checkingPublisher{pool: pool, checks: checks, events: events})
	locationService := service.NewLocationService(locationRepo, manager)

	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := pool.Exec(cleanupCtx, "DELETE FROM vehicles WHERE id = ANY($1)", []string{vehicleAID, vehicleBID}); err != nil {
			t.Errorf("failed to clean up restricted-alert vehicles: %v", err)
		}
		if _, err := pool.Exec(cleanupCtx, "DELETE FROM geofences WHERE id = $1", geofenceID); err != nil {
			t.Errorf("failed to clean up restricted-alert geofence: %v", err)
		}
	})
	t.Cleanup(manager.Close)

	for index, vehicleID := range []string{vehicleAID, vehicleBID} {
		vehicle := &model.Vehicle{
			ID: vehicleID, VehicleNumber: "TEST-RESTRICTED-" + vehicleID,
			DriverName: "Restricted Zone Driver", VehicleType: "truck", Phone: "+1234567890",
			Status: model.VehicleStatusActive, CreatedAt: time.Now().UTC().Add(time.Duration(index) * time.Second),
		}
		if err := vehicleRepo.Create(ctx, vehicle); err != nil {
			t.Fatalf("failed to create restricted-alert vehicle: %v", err)
		}
	}
	geofence := &model.Geofence{
		ID: geofenceID, Name: "Automatic Restricted Zone " + geofenceID,
		Description: "Restricted alerts are automatic for every vehicle", Category: model.CategoryRestrictedZone,
		Coordinates: [][]float64{{70, -32}, {72, -32}, {72, -30}, {70, -30}, {70, -32}},
		CreatedAt:   time.Now().UTC(),
	}
	if err := geofenceRepo.Create(ctx, geofence); err != nil {
		t.Fatalf("failed to create restricted-alert geofence: %v", err)
	}

	// Vehicle A also has a matching manual rule. Each violation must still yield
	// exactly one event; vehicle B has no manual rule but is monitored automatically.
	vehicleAForRule := vehicleAID
	if _, err := alertRepo.Create(ctx, &model.AlertRule{
		ID: id.NewAlertID(), GeofenceID: geofenceID, VehicleID: &vehicleAForRule,
		EventType: "both", Status: "active", CreatedAt: time.Now().UTC(),
	}); err != nil {
		t.Fatalf("failed to create the duplicate-prevention manual rule: %v", err)
	}

	baseTime := time.Now().UTC().Add(-15 * time.Minute).Truncate(time.Second)
	for index, vehicleID := range []string{vehicleAID, vehicleBID} {
		result, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{
			VehicleID: vehicleID, Latitude: 75, Longitude: -35,
			Timestamp: baseTime.Add(time.Duration(index) * time.Second).Format(time.RFC3339),
		})
		if err != nil {
			t.Fatalf("failed to establish outside baseline for vehicle %s: %v", vehicleID, err)
		}
		if len(result.Violations) != 0 {
			t.Fatalf("baseline generated transition events for vehicle %s: %+v", vehicleID, result.Violations)
		}
	}
	select {
	case event := <-events:
		t.Fatalf("initial baselines generated an alert: %+v", event)
	case <-time.After(100 * time.Millisecond):
	}

	entryTime := baseTime.Add(time.Minute)
	for index, vehicleID := range []string{vehicleAID, vehicleBID} {
		result, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{
			VehicleID: vehicleID, Latitude: 71, Longitude: -31,
			Timestamp: entryTime.Add(time.Duration(index) * time.Second).Format(time.RFC3339),
		})
		if err != nil {
			t.Fatalf("failed to enter restricted zone for vehicle %s: %v", vehicleID, err)
		}
		if len(result.Violations) != 1 || result.Violations[0].EventType != model.EventTypeEntry || result.Violations[0].GeofenceID != geofenceID {
			t.Fatalf("expected one restricted-zone entry violation for vehicle %s, got %+v", vehicleID, result.Violations)
		}
		event := receiveAlertEvent(t, events)
		if event.EventType != "entry" || event.Geofence.GeofenceID != geofenceID || event.Vehicle.VehicleID != vehicleID {
			t.Fatalf("unexpected automatic restricted-zone entry alert: %+v", event)
		}
		if !receivePersistenceCheck(t, checks) {
			t.Fatalf("entry alert for vehicle %s was published before persistence", vehicleID)
		}
	}

	stay, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{
		VehicleID: vehicleAID, Latitude: 71.5, Longitude: -31.5,
		Timestamp: entryTime.Add(3 * time.Second).Format(time.RFC3339),
	})
	if err != nil {
		t.Fatalf("failed to keep vehicle A inside restricted zone: %v", err)
	}
	if len(stay.Violations) != 0 {
		t.Fatalf("repeated inside location generated a duplicate violation: %+v", stay.Violations)
	}
	select {
	case event := <-events:
		t.Fatalf("repeated inside location generated a duplicate alert: %+v", event)
	case <-time.After(100 * time.Millisecond):
	}

	exitTime := entryTime.Add(time.Minute)
	for index, vehicleID := range []string{vehicleAID, vehicleBID} {
		result, err := locationService.UpdateLocation(ctx, service.UpdateLocationInput{
			VehicleID: vehicleID, Latitude: 75, Longitude: -35,
			Timestamp: exitTime.Add(time.Duration(index) * time.Second).Format(time.RFC3339),
		})
		if err != nil {
			t.Fatalf("failed to exit restricted zone for vehicle %s: %v", vehicleID, err)
		}
		if len(result.Violations) != 1 || result.Violations[0].EventType != model.EventTypeExit || result.Violations[0].GeofenceID != geofenceID {
			t.Fatalf("expected one restricted-zone exit violation for vehicle %s, got %+v", vehicleID, result.Violations)
		}
		event := receiveAlertEvent(t, events)
		if event.EventType != "exit" || event.Geofence.GeofenceID != geofenceID || event.Vehicle.VehicleID != vehicleID {
			t.Fatalf("unexpected automatic restricted-zone exit alert: %+v", event)
		}
		if !receivePersistenceCheck(t, checks) {
			t.Fatalf("exit alert for vehicle %s was published before persistence", vehicleID)
		}
	}

	var persistedViolations, vehicleBRules int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM violations WHERE geofence_id = $1 AND vehicle_id = ANY($2)`, geofenceID, []string{vehicleAID, vehicleBID}).Scan(&persistedViolations); err != nil {
		t.Fatalf("failed to count restricted-zone violations: %v", err)
	}
	if persistedViolations != 4 {
		t.Fatalf("expected exactly four persisted restricted-zone transitions, got %d", persistedViolations)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM alert_rules WHERE geofence_id = $1 AND vehicle_id = $2`, geofenceID, vehicleBID).Scan(&vehicleBRules); err != nil {
		t.Fatalf("failed to verify vehicle B has no manual rule: %v", err)
	}
	if vehicleBRules != 0 {
		t.Fatalf("expected vehicle B to have no manual alert rule, got %d", vehicleBRules)
	}
	select {
	case event := <-events:
		t.Fatalf("restricted violation produced an extra or duplicate notification: %+v", event)
	case <-time.After(100 * time.Millisecond):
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
