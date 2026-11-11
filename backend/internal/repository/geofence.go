package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/geo"
	"mapup-geofencing/internal/model"
)

// GeofenceRepository defines data access methods for geofences
type GeofenceRepository interface {
	Create(ctx context.Context, g *model.Geofence) error
	List(ctx context.Context, categoryFilter string) ([]model.Geofence, error)
}

type postgresGeofenceRepository struct {
	pool *pgxpool.Pool
}

// NewGeofenceRepository creates a new GeofenceRepository backed by PostgreSQL
func NewGeofenceRepository(pool *pgxpool.Pool) GeofenceRepository {
	return &postgresGeofenceRepository{pool: pool}
}

func (r *postgresGeofenceRepository) Create(ctx context.Context, g *model.Geofence) error {
	wkt := geo.CoordinatesToPolygonWKT(g.Coordinates)

	query := `
		INSERT INTO geofences (id, name, description, boundary, category, created_at)
		VALUES ($1, $2, $3, ST_GeomFromText($4, 4326), $5, $6)
	`

	if g.CreatedAt.IsZero() {
		g.CreatedAt = time.Now().UTC()
	}

	_, err := r.pool.Exec(ctx, query, g.ID, g.Name, g.Description, wkt, g.Category, g.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23514" && pgErr.ConstraintName == "chk_geofences_valid_polygon" {
			return apperror.NewValidationError("invalid polygon geometry: boundary is self-intersecting or topologically invalid")
		}
		return fmt.Errorf("failed to insert geofence: %w", err)
	}

	return nil
}

func (r *postgresGeofenceRepository) List(ctx context.Context, categoryFilter string) ([]model.Geofence, error) {
	query := `
		SELECT id, name, description, category, created_at, ST_AsGeoJSON(boundary)
		FROM geofences
		WHERE ($1 = '' OR category = $1)
		ORDER BY created_at DESC
	`

	rows, err := r.pool.Query(ctx, query, categoryFilter)
	if err != nil {
		return nil, fmt.Errorf("failed to query geofences: %w", err)
	}
	defer rows.Close()

	geofences := make([]model.Geofence, 0)
	for rows.Next() {
		var g model.Geofence
		var geoJSONStr string

		if err := rows.Scan(&g.ID, &g.Name, &g.Description, &g.Category, &g.CreatedAt, &geoJSONStr); err != nil {
			return nil, fmt.Errorf("failed to scan geofence row: %w", err)
		}

		coords, err := geo.GeoJSONToCoordinates(geoJSONStr)
		if err != nil {
			return nil, fmt.Errorf("failed to parse geofence coordinates: %w", err)
		}
		g.Coordinates = coords

		geofences = append(geofences, g)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error during geofence iteration: %w", err)
	}

	return geofences, nil
}
