package repository_test

import (
	"context"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"mapup-geofencing/internal/config"
	"mapup-geofencing/internal/db"
	"mapup-geofencing/internal/id"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/repository"
)

func setupTestDB(t *testing.T) *pgxpool.Pool {
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		t.Skip("SKIP: TestLocationIntegration requires TEST_DATABASE_URL pointing to a dedicated PostgreSQL/PostGIS test database (database name must end in _test)")
		return nil
	}

	poolConfig, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		t.Fatalf("invalid TEST_DATABASE_URL: %v", err)
	}
	if !strings.HasSuffix(poolConfig.ConnConfig.Database, "_test") {
		t.Fatalf("unsafe TEST_DATABASE_URL database name %q: dedicated integration test databases must end in _test", poolConfig.ConnConfig.Database)
	}

	cfg := &config.Config{
		DatabaseURL:       dbURL,
		DBMaxConns:        10,
		DBMinConns:        2,
		DBMaxConnLifetime: 5 * time.Minute,
		DBMaxConnIdleTime: 1 * time.Minute,
	}

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	pool, err := db.NewPool(ctx, cfg)
	if err != nil {
		t.Fatalf("TEST_DATABASE_URL is configured but the PostgreSQL/PostGIS test database is unavailable: %v", err)
		return nil
	}

	if err := db.RunMigrations(ctx, pool); err != nil {
		pool.Close()
		t.Fatalf("integration test database migrations failed: %v", err)
	}

	return pool
}

func TestLocationIntegration(t *testing.T) {
	pool := setupTestDB(t)
	if pool == nil {
		return
	}
	t.Cleanup(pool.Close)

	ctx := context.Background()
	locRepo := repository.NewLocationRepository(pool)
	geoRepo := repository.NewGeofenceRepository(pool)
	vehRepo := repository.NewVehicleRepository(pool)

	testVehID := id.NewVehicleID()
	geoAID := id.NewGeofenceID()
	geoBID := id.NewGeofenceID()
	zoneAName := "Integration Zone A " + geoAID
	zoneBName := "Integration Zone B " + geoBID
	// Register cleanup before creating fixtures so partial setup failures are safe.
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := pool.Exec(cleanupCtx, "DELETE FROM vehicles WHERE id = $1", testVehID); err != nil {
			t.Errorf("failed to clean up integration vehicle: %v", err)
		}
		if _, err := pool.Exec(cleanupCtx, "DELETE FROM geofences WHERE id = ANY($1)", []string{geoAID, geoBID}); err != nil {
			t.Errorf("failed to clean up integration geofences: %v", err)
		}
	})

	// 1. Create a test vehicle
	veh := &model.Vehicle{
		ID:            testVehID,
		VehicleNumber: "TEST-INT-" + testVehID,
		DriverName:    "Integration Driver",
		VehicleType:   "truck",
		Phone:         "+1234567890",
		Status:        model.VehicleStatusActive,
		CreatedAt:     time.Now().UTC(),
	}
	if err := vehRepo.Create(ctx, veh); err != nil {
		t.Fatalf("failed to create test vehicle: %v", err)
	}

	// 2. Create two overlapping test geofences: Zone A and Zone B
	// Zone A: [10.0, 10.0] to [12.0, 12.0]
	geoA := &model.Geofence{
		ID:          geoAID,
		Name:        zoneAName,
		Description: "Zone A for integration testing " + geoAID,
		Category:    model.CategoryDeliveryZone,
		Coordinates: [][]float64{
			{10.0, 10.0},
			{12.0, 10.0},
			{12.0, 12.0},
			{10.0, 12.0},
			{10.0, 10.0},
		},
		CreatedAt: time.Now().UTC(),
	}
	if err := geoRepo.Create(ctx, geoA); err != nil {
		t.Fatalf("failed to create test geofence A: %v", err)
	}

	// Zone B: [11.0, 11.0] to [13.0, 13.0] (overlaps with Zone A between [11.0, 11.0] and [12.0, 12.0])
	geoB := &model.Geofence{
		ID:          geoBID,
		Name:        zoneBName,
		Description: "Zone B overlapping Zone A " + geoBID,
		Category:    model.CategoryRestrictedZone,
		Coordinates: [][]float64{
			{11.0, 11.0},
			{13.0, 11.0},
			{13.0, 13.0},
			{11.0, 13.0},
			{11.0, 11.0},
		},
		CreatedAt: time.Now().UTC(),
	}
	if err := geoRepo.Create(ctx, geoB); err != nil {
		t.Fatalf("failed to create test geofence B: %v", err)
	}

	// --- TEST 1: First update inside Zone A (Baseline) ---
	// Should NOT generate any violation events (baseline creation)
	t1 := time.Date(2025, 1, 15, 10, 0, 0, 0, time.UTC)
	currentGeos, violations, err := locRepo.UpdateLocation(ctx, testVehID, 10.5, 10.5, t1)
	if err != nil {
		t.Fatalf("UpdateLocation 1 failed: %v", err)
	}

	if len(currentGeos) != 1 || currentGeos[0].GeofenceID != geoA.ID {
		t.Fatalf("expected vehicle in Zone A, got: %+v", currentGeos)
	}
	if len(violations) != 0 {
		t.Fatalf("expected 0 violations on first update (baseline), got %d", len(violations))
	}

	// Verify entered_at in database
	var enteredAtA time.Time
	err = pool.QueryRow(ctx, "SELECT entered_at FROM vehicle_geofence_state WHERE vehicle_id = $1 AND geofence_id = $2", testVehID, geoA.ID).Scan(&enteredAtA)
	if err != nil {
		t.Fatalf("failed to query vehicle_geofence_state: %v", err)
	}
	if !enteredAtA.Equal(t1) {
		t.Fatalf("expected entered_at %v, got %v", t1, enteredAtA)
	}

	// --- TEST 2: Second update moving into overlapping region [11.5, 11.5] (inside both Zone A and Zone B) ---
	// Must:
	// - Stay inside Zone A (entered_at must NOT change)
	// - Enter Zone B (generate 1 entry violation for Zone B)
	t2 := time.Date(2025, 1, 15, 10, 5, 0, 0, time.UTC)
	currentGeos, violations, err = locRepo.UpdateLocation(ctx, testVehID, 11.5, 11.5, t2)
	if err != nil {
		t.Fatalf("UpdateLocation 2 failed: %v", err)
	}

	if len(currentGeos) != 2 {
		t.Fatalf("expected vehicle inside 2 geofences, got %d", len(currentGeos))
	}
	if len(violations) != 1 || violations[0].EventType != model.EventTypeEntry || violations[0].GeofenceID != geoB.ID {
		t.Fatalf("expected 1 entry violation for Zone B, got %+v", violations)
	}

	// Verify Zone A entered_at is PRESERVED (still t1)
	var recheckedEnteredAtA time.Time
	err = pool.QueryRow(ctx, "SELECT entered_at FROM vehicle_geofence_state WHERE vehicle_id = $1 AND geofence_id = $2", testVehID, geoA.ID).Scan(&recheckedEnteredAtA)
	if err != nil {
		t.Fatalf("failed to re-query Zone A entered_at: %v", err)
	}
	if !recheckedEnteredAtA.Equal(t1) {
		t.Fatalf("entered_at for Zone A was overwritten! expected %v, got %v", t1, recheckedEnteredAtA)
	}

	// --- TEST 3: Third update staying in overlapping region ---
	// Remaining inside should generate NO violations
	t3 := time.Date(2025, 1, 15, 10, 10, 0, 0, time.UTC)
	currentGeos, violations, err = locRepo.UpdateLocation(ctx, testVehID, 11.6, 11.6, t3)
	if err != nil {
		t.Fatalf("UpdateLocation 3 failed: %v", err)
	}
	if len(violations) != 0 {
		t.Fatalf("expected 0 violations when remaining inside, got %d", len(violations))
	}

	// --- TEST 4: Fourth update moving to boundary point [10.0, 10.0] of Zone A ---
	// Boundary points must count as INSIDE (ST_Covers). Exits Zone B, stays in Zone A.
	t4 := time.Date(2025, 1, 15, 10, 15, 0, 0, time.UTC)
	currentGeos, violations, err = locRepo.UpdateLocation(ctx, testVehID, 10.0, 10.0, t4)
	if err != nil {
		t.Fatalf("UpdateLocation 4 failed: %v", err)
	}
	if len(currentGeos) != 1 || currentGeos[0].GeofenceID != geoA.ID {
		t.Fatalf("expected vehicle on boundary to be inside Zone A, got %+v", currentGeos)
	}
	if len(violations) != 1 || violations[0].EventType != model.EventTypeExit || violations[0].GeofenceID != geoB.ID {
		t.Fatalf("expected 1 exit violation for Zone B, got %+v", violations)
	}

	// --- TEST 5: Fifth update moving outside all geofences [5.0, 5.0] ---
	// Should exit Zone A -> 1 exit violation
	t5 := time.Date(2025, 1, 15, 10, 20, 0, 0, time.UTC)
	currentGeos, violations, err = locRepo.UpdateLocation(ctx, testVehID, 5.0, 5.0, t5)
	if err != nil {
		t.Fatalf("UpdateLocation 5 failed: %v", err)
	}
	if len(currentGeos) != 0 {
		t.Fatalf("expected vehicle outside all zones, got %d", len(currentGeos))
	}
	if len(violations) != 1 || violations[0].EventType != model.EventTypeExit || violations[0].GeofenceID != geoA.ID {
		t.Fatalf("expected 1 exit violation for Zone A, got %+v", violations)
	}

	// --- TEST 6: Location history verification ---
	// Exactly 5 location records should exist in vehicle_locations table
	var locationCount int
	err = pool.QueryRow(ctx, "SELECT COUNT(*) FROM vehicle_locations WHERE vehicle_id = $1", testVehID).Scan(&locationCount)
	if err != nil {
		t.Fatalf("failed to count vehicle_locations: %v", err)
	}
	if locationCount != 5 {
		t.Fatalf("expected 5 historical location records, got %d", locationCount)
	}

	// --- TEST 7: GetVehicleLocation verification ---
	vNum, latestLoc, activeGeos, err := locRepo.GetVehicleLocation(ctx, testVehID)
	if err != nil {
		t.Fatalf("GetVehicleLocation failed: %v", err)
	}
	if vNum != veh.VehicleNumber {
		t.Errorf("expected vehicle_number %s, got %s", veh.VehicleNumber, vNum)
	}
	if latestLoc == nil || latestLoc.Latitude != 5.0 || latestLoc.Longitude != 5.0 {
		t.Errorf("expected latest location at (5.0, 5.0), got %+v", latestLoc)
	}
	if len(activeGeos) != 0 {
		t.Errorf("expected 0 active geofences, got %d", len(activeGeos))
	}

	// --- TEST 8: Concurrent updates for the same vehicle (SELECT ... FOR UPDATE serialization) ---
	var wg sync.WaitGroup
	concurrentCount := 8
	errorsChan := make(chan error, concurrentCount)
	violationsChan := make(chan model.Violation, concurrentCount*2)
	resultsChan := make(chan []model.CurrentGeofenceStatus, concurrentCount)
	concurrentStart := time.Date(2025, 1, 15, 11, 0, 0, 0, time.UTC)
	concurrentEnd := concurrentStart.Add(time.Duration(concurrentCount-1) * time.Minute)

	for i := 0; i < concurrentCount; i++ {
		wg.Add(1)
		go func(offset int) {
			defer wg.Done()
			updateTime := concurrentStart.Add(time.Duration(offset) * time.Minute)
			currentGeos, violations, err := locRepo.UpdateLocation(ctx, testVehID, 10.5, 10.5, updateTime)
			if err != nil {
				errorsChan <- err
				return
			}
			resultsChan <- currentGeos
			for _, violation := range violations {
				violationsChan <- violation
			}
		}(i)
	}
	wg.Wait()
	close(errorsChan)
	close(violationsChan)
	close(resultsChan)

	for err := range errorsChan {
		t.Fatalf("concurrent UpdateLocation failed: %v", err)
	}

	var concurrentEntryEvents int
	for violation := range violationsChan {
		if violation.EventType == model.EventTypeEntry && violation.GeofenceID == geoA.ID {
			concurrentEntryEvents++
		}
	}
	if concurrentEntryEvents != 1 {
		t.Fatalf("expected exactly 1 concurrent entry violation for Zone A, got %d", concurrentEntryEvents)
	}

	var persistedEntryEvents int
	err = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM violations
		WHERE vehicle_id = $1 AND geofence_id = $2 AND event_type = $3
	`, testVehID, geoA.ID, model.EventTypeEntry).Scan(&persistedEntryEvents)
	if err != nil {
		t.Fatalf("failed to count persisted concurrent entry violations: %v", err)
	}
	if persistedEntryEvents != 1 {
		t.Fatalf("expected exactly 1 persisted entry violation for Zone A, got %d", persistedEntryEvents)
	}
	completedUpdates := 0
	for currentGeos := range resultsChan {
		completedUpdates++
		if len(currentGeos) != 1 || currentGeos[0].GeofenceID != geoA.ID {
			t.Fatalf("expected each concurrent update to finish inside Zone A only, got %+v", currentGeos)
		}
	}
	if completedUpdates != concurrentCount {
		t.Fatalf("expected %d successful concurrent updates, got %d", concurrentCount, completedUpdates)
	}
	_, latestLocation, finalGeos, err := locRepo.GetVehicleLocation(ctx, testVehID)
	if err != nil {
		t.Fatalf("failed to check final location state after concurrent updates: %v", err)
	}
	if latestLocation == nil || latestLocation.Latitude != 10.5 || latestLocation.Longitude != 10.5 {
		t.Fatalf("expected final location at (10.5, 10.5), got %+v", latestLocation)
	}
	if len(finalGeos) != 1 || finalGeos[0].GeofenceID != geoA.ID {
		t.Fatalf("expected final membership in Zone A only, got %+v", finalGeos)
	}

	// Confirm all eight records from this concurrent batch were persisted.
	err = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM vehicle_locations
		WHERE vehicle_id = $1 AND recorded_at >= $2 AND recorded_at <= $3
	`, testVehID, concurrentStart, concurrentEnd).Scan(&locationCount)
	if err != nil {
		t.Fatalf("failed to count concurrent vehicle location records: %v", err)
	}
	if locationCount != concurrentCount {
		t.Fatalf("expected %d concurrent location records, got %d", concurrentCount, locationCount)
	}
}

func TestVehicleLocationIsolationIntegration(t *testing.T) {
	pool := setupTestDB(t)
	if pool == nil {
		return
	}
	t.Cleanup(pool.Close)

	ctx := context.Background()
	vehicleRepo := repository.NewVehicleRepository(pool)
	locationRepo := repository.NewLocationRepository(pool)
	firstID := id.NewVehicleID()
	secondID := id.NewVehicleID()
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := pool.Exec(cleanupCtx, "DELETE FROM vehicles WHERE id = ANY($1)", []string{firstID, secondID}); err != nil {
			t.Errorf("failed to clean up location isolation vehicles: %v", err)
		}
	})

	for i, vehicleID := range []string{firstID, secondID} {
		vehicle := &model.Vehicle{
			ID:            vehicleID,
			VehicleNumber: "TEST-ISOLATION-" + vehicleID,
			DriverName:    "Location Isolation Driver",
			VehicleType:   "truck",
			Phone:         "+1234567890",
			Status:        model.VehicleStatusActive,
			CreatedAt:     time.Now().UTC().Add(time.Duration(i) * time.Millisecond),
		}
		if err := vehicleRepo.Create(ctx, vehicle); err != nil {
			t.Fatalf("failed to create isolation test vehicle %s: %v", vehicleID, err)
		}
	}

	firstTimestamp := time.Date(2026, 11, 13, 10, 0, 0, 0, time.UTC)
	secondInitialTimestamp := firstTimestamp.Add(time.Minute)
	secondUpdatedTimestamp := secondInitialTimestamp.Add(time.Minute)

	if _, _, err := locationRepo.UpdateLocation(ctx, firstID, 70.0, 170.0, firstTimestamp); err != nil {
		t.Fatalf("failed to set first vehicle's initial location: %v", err)
	}
	if _, _, err := locationRepo.UpdateLocation(ctx, secondID, -70.0, -170.0, secondInitialTimestamp); err != nil {
		t.Fatalf("failed to set second vehicle's initial location: %v", err)
	}
	if _, _, err := locationRepo.UpdateLocation(ctx, secondID, -71.0, -171.0, secondUpdatedTimestamp); err != nil {
		t.Fatalf("failed to update second vehicle's location: %v", err)
	}

	_, firstLocation, _, err := locationRepo.GetVehicleLocation(ctx, firstID)
	if err != nil {
		t.Fatalf("failed to retrieve first vehicle's location: %v", err)
	}
	if firstLocation == nil || firstLocation.Latitude != 70.0 || firstLocation.Longitude != 170.0 || !firstLocation.RecordedAt.Equal(firstTimestamp) {
		t.Fatalf("second vehicle update changed first vehicle's latest location: %+v", firstLocation)
	}

	_, secondLocation, _, err := locationRepo.GetVehicleLocation(ctx, secondID)
	if err != nil {
		t.Fatalf("failed to retrieve second vehicle's location: %v", err)
	}
	if secondLocation == nil || secondLocation.Latitude != -71.0 || secondLocation.Longitude != -171.0 || !secondLocation.RecordedAt.Equal(secondUpdatedTimestamp) {
		t.Fatalf("second vehicle's latest location or timestamp was not updated independently: %+v", secondLocation)
	}
}
