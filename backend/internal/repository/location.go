package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/id"
	"mapup-geofencing/internal/model"
)

// LocationRepository defines data access operations for vehicle tracking and geofence state
type LocationRepository interface {
	UpdateLocation(ctx context.Context, vehicleID string, lat, lng float64, recordedAt time.Time) ([]model.CurrentGeofenceStatus, []model.Violation, error)
	UpdateLocationWithCurrent(ctx context.Context, vehicleID string, lat, lng float64, recordedAt time.Time) ([]model.CurrentGeofenceStatus, []model.Violation, *model.VehicleLocation, error)
	GetVehicleLocation(ctx context.Context, vehicleID string) (string, *model.VehicleLocation, []model.CurrentGeofenceStatus, error)
}

type postgresLocationRepository struct {
	pool *pgxpool.Pool
}

// NewLocationRepository creates a new PostgreSQL backed LocationRepository
func NewLocationRepository(pool *pgxpool.Pool) LocationRepository {
	return &postgresLocationRepository{pool: pool}
}

// containingGeofence represents a geofence covering the current coordinates
type containingGeofence struct {
	ID       string
	Name     string
	Category string
}

func (r *postgresLocationRepository) UpdateLocation(ctx context.Context, vehicleID string, lat, lng float64, recordedAt time.Time) ([]model.CurrentGeofenceStatus, []model.Violation, error) {
	currentGeofences, violations, _, err := r.UpdateLocationWithCurrent(ctx, vehicleID, lat, lng, recordedAt)
	return currentGeofences, violations, err
}

func (r *postgresLocationRepository) UpdateLocationWithCurrent(ctx context.Context, vehicleID string, lat, lng float64, recordedAt time.Time) ([]model.CurrentGeofenceStatus, []model.Violation, *model.VehicleLocation, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	// 1. Lock the vehicle row using SELECT ... FOR UPDATE to serialize concurrent updates for this vehicle
	var lockedVehicleID string
	err = tx.QueryRow(ctx, "SELECT id FROM vehicles WHERE id = $1 FOR UPDATE", vehicleID).Scan(&lockedVehicleID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, nil, apperror.ErrNotFound
		}
		return nil, nil, nil, fmt.Errorf("failed to lock vehicle row: %w", err)
	}

	// 2. Read the previous canonical location. This also identifies the first update
	// and lets the POST response use the same ordering as the GET endpoint.
	var latestLocation *model.VehicleLocation
	var previousLocation model.VehicleLocation
	previousLocation.VehicleID = vehicleID
	err = tx.QueryRow(ctx, `
		SELECT id, latitude, longitude, recorded_at, created_at
		FROM vehicle_locations
		WHERE vehicle_id = $1
		ORDER BY recorded_at DESC, id DESC
		LIMIT 1
	`, vehicleID).Scan(&previousLocation.ID, &previousLocation.Latitude, &previousLocation.Longitude, &previousLocation.RecordedAt, &previousLocation.CreatedAt)
	if err == nil {
		latestLocation = &previousLocation
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, nil, fmt.Errorf("failed to query previous latest location: %w", err)
	}
	hasHistory := latestLocation != nil
	staleUpdate := latestLocation != nil && recordedAt.Before(latestLocation.RecordedAt)

	insertLocation := func() error {
		_, err := tx.Exec(ctx, `
			INSERT INTO vehicle_locations (vehicle_id, point, latitude, longitude, recorded_at, created_at)
			VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326), $4, $5, $6, NOW())
		`, vehicleID, lng, lat, lat, lng, recordedAt)
		return err
	}

	if staleUpdate {
		// Historical pings remain in the audit log, but they cannot change live state.
		if err := insertLocation(); err != nil {
			return nil, nil, nil, fmt.Errorf("failed to insert historical vehicle location: %w", err)
		}

		rows, err := tx.Query(ctx, `
			SELECT g.id, g.name, g.category
			FROM vehicle_geofence_state s
			JOIN geofences g ON g.id = s.geofence_id
			WHERE s.vehicle_id = $1
			ORDER BY g.name ASC
		`, vehicleID)
		if err != nil {
			return nil, nil, nil, fmt.Errorf("failed to query current geofences for historical update: %w", err)
		}
		currentGeofences := make([]model.CurrentGeofenceStatus, 0)
		for rows.Next() {
			var geofence model.CurrentGeofenceStatus
			if err := rows.Scan(&geofence.GeofenceID, &geofence.GeofenceName, &geofence.Category); err != nil {
				rows.Close()
				return nil, nil, nil, fmt.Errorf("failed to scan current geofence for historical update: %w", err)
			}
			geofence.Status = "inside"
			currentGeofences = append(currentGeofences, geofence)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, nil, nil, fmt.Errorf("failed to read current geofences for historical update: %w", err)
		}
		rows.Close()

		if err := tx.Commit(ctx); err != nil {
			return nil, nil, nil, fmt.Errorf("failed to commit historical location update: %w", err)
		}
		return currentGeofences, nil, latestLocation, nil
	}

	// 3. Query all geofences covering the new point using ST_Covers (boundary points are inside)
	// PostGIS ST_MakePoint takes (longitude, latitude)
	geofenceQuery := `
		SELECT id, name, category
		FROM geofences
		WHERE ST_Covers(boundary, ST_SetSRID(ST_MakePoint($1, $2), 4326))
		ORDER BY name ASC
	`
	rows, err := tx.Query(ctx, geofenceQuery, lng, lat)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("failed to query covering geofences: %w", err)
	}
	defer rows.Close()

	var currentGeos []containingGeofence
	currentMap := make(map[string]containingGeofence)
	for rows.Next() {
		var cg containingGeofence
		if err := rows.Scan(&cg.ID, &cg.Name, &cg.Category); err != nil {
			return nil, nil, nil, fmt.Errorf("failed to scan covering geofence: %w", err)
		}
		currentGeos = append(currentGeos, cg)
		currentMap[cg.ID] = cg
	}
	if err := rows.Err(); err != nil {
		return nil, nil, nil, fmt.Errorf("error during covering geofence iteration: %w", err)
	}
	rows.Close()

	// 4. Retrieve vehicle's previous geofence state
	stateRows, err := tx.Query(ctx, "SELECT geofence_id, entered_at FROM vehicle_geofence_state WHERE vehicle_id = $1", vehicleID)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("failed to query vehicle geofence state: %w", err)
	}
	defer stateRows.Close()

	previousMap := make(map[string]time.Time)
	for stateRows.Next() {
		var gid string
		var enteredAt time.Time
		if err := stateRows.Scan(&gid, &enteredAt); err != nil {
			return nil, nil, nil, fmt.Errorf("failed to scan previous state: %w", err)
		}
		previousMap[gid] = enteredAt
	}
	if err := stateRows.Err(); err != nil {
		return nil, nil, nil, fmt.Errorf("error during previous state iteration: %w", err)
	}
	stateRows.Close()

	var generatedViolations []model.Violation

	if !hasHistory {
		// First location update establishes baseline.
		// Requirement: Do not generate entry or exit events on the first update.
		// Reconcile state without events in case location history was reset independently.
		var exitedIDs []string
		for gid := range previousMap {
			if _, exists := currentMap[gid]; !exists {
				exitedIDs = append(exitedIDs, gid)
			}
		}
		if len(exitedIDs) > 0 {
			if _, err := tx.Exec(ctx, `
				DELETE FROM vehicle_geofence_state
				WHERE vehicle_id = $1 AND geofence_id = ANY($2)
			`, vehicleID, exitedIDs); err != nil {
				return nil, nil, nil, fmt.Errorf("failed to reconcile baseline geofence state: %w", err)
			}
		}

		for _, cg := range currentGeos {
			if _, exists := previousMap[cg.ID]; exists {
				continue
			}
			_, err := tx.Exec(ctx, `
				INSERT INTO vehicle_geofence_state (vehicle_id, geofence_id, entered_at)
				VALUES ($1, $2, $3)
			`, vehicleID, cg.ID, recordedAt)
			if err != nil {
				return nil, nil, nil, fmt.Errorf("failed to insert initial geofence state: %w", err)
			}
		}
	} else {
		// Subsequent update: calculate transitions (entered, exited, stayed)
		var enteredIDs []string
		var exitedIDs []string

		for gid := range currentMap {
			if _, exists := previousMap[gid]; !exists {
				enteredIDs = append(enteredIDs, gid)
			}
		}

		for gid := range previousMap {
			if _, exists := currentMap[gid]; !exists {
				exitedIDs = append(exitedIDs, gid)
			}
		}

		// Delete exited memberships
		if len(exitedIDs) > 0 {
			_, err := tx.Exec(ctx, `
				DELETE FROM vehicle_geofence_state
				WHERE vehicle_id = $1 AND geofence_id = ANY($2)
			`, vehicleID, exitedIDs)
			if err != nil {
				return nil, nil, nil, fmt.Errorf("failed to delete exited geofence state: %w", err)
			}

			// Record exit violations
			for _, gid := range exitedIDs {
				viol := model.Violation{
					ID:         id.NewViolationID(),
					VehicleID:  vehicleID,
					GeofenceID: gid,
					EventType:  model.EventTypeExit,
					Latitude:   lat,
					Longitude:  lng,
					Timestamp:  recordedAt,
				}
				_, err := tx.Exec(ctx, `
					INSERT INTO violations (id, vehicle_id, geofence_id, event_type, latitude, longitude, timestamp, created_at)
					VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
				`, viol.ID, viol.VehicleID, viol.GeofenceID, viol.EventType, viol.Latitude, viol.Longitude, viol.Timestamp)
				if err != nil {
					return nil, nil, nil, fmt.Errorf("failed to record exit violation: %w", err)
				}
				generatedViolations = append(generatedViolations, viol)
			}
		}

		// Insert newly entered memberships (preserving entered_at for stayed geofences)
		if len(enteredIDs) > 0 {
			for _, gid := range enteredIDs {
				_, err := tx.Exec(ctx, `
					INSERT INTO vehicle_geofence_state (vehicle_id, geofence_id, entered_at)
					VALUES ($1, $2, $3)
				`, vehicleID, gid, recordedAt)
				if err != nil {
					return nil, nil, nil, fmt.Errorf("failed to insert entered geofence state: %w", err)
				}

				// Record entry violations
				viol := model.Violation{
					ID:         id.NewViolationID(),
					VehicleID:  vehicleID,
					GeofenceID: gid,
					EventType:  model.EventTypeEntry,
					Latitude:   lat,
					Longitude:  lng,
					Timestamp:  recordedAt,
				}
				_, err = tx.Exec(ctx, `
					INSERT INTO violations (id, vehicle_id, geofence_id, event_type, latitude, longitude, timestamp, created_at)
					VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
				`, viol.ID, viol.VehicleID, viol.GeofenceID, viol.EventType, viol.Latitude, viol.Longitude, viol.Timestamp)
				if err != nil {
					return nil, nil, nil, fmt.Errorf("failed to record entry violation: %w", err)
				}
				generatedViolations = append(generatedViolations, viol)
			}
		}
	}

	// 5. Store location in vehicle_locations history
	if err := insertLocation(); err != nil {
		return nil, nil, nil, fmt.Errorf("failed to insert vehicle location: %w", err)
	}
	if latestLocation == nil || !recordedAt.Before(latestLocation.RecordedAt) {
		latestLocation = &model.VehicleLocation{
			VehicleID:  vehicleID,
			Latitude:   lat,
			Longitude:  lng,
			RecordedAt: recordedAt,
		}
	}

	// 6. Commit transaction atomically
	if err := tx.Commit(ctx); err != nil {
		return nil, nil, nil, fmt.Errorf("failed to commit location update transaction: %w", err)
	}

	// Format current geofences for POST /vehicles/location response
	responseStatuses := make([]model.CurrentGeofenceStatus, len(currentGeos))
	for i, cg := range currentGeos {
		responseStatuses[i] = model.CurrentGeofenceStatus{
			GeofenceID:   cg.ID,
			GeofenceName: cg.Name,
			Status:       "inside",
			Category:     cg.Category,
		}
	}

	return responseStatuses, generatedViolations, latestLocation, nil
}

func (r *postgresLocationRepository) GetVehicleLocation(ctx context.Context, vehicleID string) (string, *model.VehicleLocation, []model.CurrentGeofenceStatus, error) {
	// 1. Verify vehicle exists and retrieve registration number
	var vehicleNumber string
	err := r.pool.QueryRow(ctx, "SELECT vehicle_number FROM vehicles WHERE id = $1", vehicleID).Scan(&vehicleNumber)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", nil, nil, apperror.ErrNotFound
		}
		return "", nil, nil, fmt.Errorf("failed to query vehicle: %w", err)
	}

	// 2. Fetch latest location record
	latestLocQuery := `
		SELECT id, latitude, longitude, recorded_at, created_at
		FROM vehicle_locations
		WHERE vehicle_id = $1
		ORDER BY recorded_at DESC, id DESC
		LIMIT 1
	`
	var loc model.VehicleLocation
	loc.VehicleID = vehicleID
	err = r.pool.QueryRow(ctx, latestLocQuery, vehicleID).Scan(&loc.ID, &loc.Latitude, &loc.Longitude, &loc.RecordedAt, &loc.CreatedAt)
	var latestLocPtr *model.VehicleLocation
	if err == nil {
		latestLocPtr = &loc
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return "", nil, nil, fmt.Errorf("failed to query latest location: %w", err)
	}

	// 3. Fetch active geofences from vehicle_geofence_state
	currentGeosQuery := `
		SELECT g.id, g.name, g.category
		FROM vehicle_geofence_state s
		JOIN geofences g ON s.geofence_id = g.id
		WHERE s.vehicle_id = $1
		ORDER BY g.name ASC
	`
	rows, err := r.pool.Query(ctx, currentGeosQuery, vehicleID)
	if err != nil {
		return "", nil, nil, fmt.Errorf("failed to query current geofences: %w", err)
	}
	defer rows.Close()

	currentGeos := make([]model.CurrentGeofenceStatus, 0)
	for rows.Next() {
		var cgs model.CurrentGeofenceStatus
		if err := rows.Scan(&cgs.GeofenceID, &cgs.GeofenceName, &cgs.Category); err != nil {
			return "", nil, nil, fmt.Errorf("failed to scan current geofence status: %w", err)
		}
		currentGeos = append(currentGeos, cgs)
	}

	if err := rows.Err(); err != nil {
		return "", nil, nil, fmt.Errorf("error during current geofence iteration: %w", err)
	}

	return vehicleNumber, latestLocPtr, currentGeos, nil
}
