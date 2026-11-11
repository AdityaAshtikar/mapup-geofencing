package repository_test

import (
	"context"
	"os"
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
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		dbURL = "postgres://postgres:postgres@localhost:5432/geofencing?sslmode=disable"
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
		t.Skipf("Skipping integration test: cannot connect to Postgres at %s: %v", dbURL, err)
		return nil
	}

	return pool
}

func TestLocationIntegration(t *testing.T) {
	pool := setupTestDB(t)
	if pool == nil {
		return
	}
	defer pool.Close()

	ctx := context.Background()
	locRepo := repository.NewLocationRepository(pool)
	geoRepo := repository.NewGeofenceRepository(pool)
	vehRepo := repository.NewVehicleRepository(pool)

	// 1. Create a test vehicle
	testVehID := id.NewVehicleID()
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
		ID:          id.NewGeofenceID(),
		Name:        "Integration Zone A",
		Description: "Zone A for integration testing",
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
		ID:          id.NewGeofenceID(),
		Name:        "Integration Zone B",
		Description: "Zone B overlapping Zone A",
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

	for i := 0; i < concurrentCount; i++ {
		wg.Add(1)
		go func(offset int) {
			defer wg.Done()
			updateTime := time.Date(2025, 1, 15, 11, offset, 0, 0, time.UTC)
			_, _, err := locRepo.UpdateLocation(ctx, testVehID, 10.5, 10.5, updateTime)
			if err != nil {
				errorsChan <- err
			}
		}(i)
	}
	wg.Wait()
	close(errorsChan)

	for err := range errorsChan {
		t.Fatalf("concurrent UpdateLocation failed: %v", err)
	}

	// Total locations should now be 5 + 8 = 13
	err = pool.QueryRow(ctx, "SELECT COUNT(*) FROM vehicle_locations WHERE vehicle_id = $1", testVehID).Scan(&locationCount)
	if err != nil {
		t.Fatalf("failed to count vehicle_locations after concurrent test: %v", err)
	}
	if locationCount != 13 {
		t.Fatalf("expected 13 total location records, got %d", locationCount)
	}
}
