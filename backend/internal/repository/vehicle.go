package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"mapup-geofencing/internal/model"
)

var (
	// ErrDuplicateVehicle is returned when a vehicle_number already exists in the database
	ErrDuplicateVehicle = errors.New("vehicle with this vehicle_number already exists")
	// ErrVehicleNotFound is returned when a vehicle is not found
	ErrVehicleNotFound = errors.New("vehicle not found")
)

// VehicleRepository defines data access methods for vehicles
type VehicleRepository interface {
	Create(ctx context.Context, v *model.Vehicle) error
	List(ctx context.Context) ([]model.Vehicle, error)
	GetByID(ctx context.Context, id string) (*model.Vehicle, error)
}

type postgresVehicleRepository struct {
	pool *pgxpool.Pool
}

// NewVehicleRepository creates a new VehicleRepository backed by PostgreSQL
func NewVehicleRepository(pool *pgxpool.Pool) VehicleRepository {
	return &postgresVehicleRepository{pool: pool}
}

func (r *postgresVehicleRepository) Create(ctx context.Context, v *model.Vehicle) error {
	query := `
		INSERT INTO vehicles (id, vehicle_number, driver_name, vehicle_type, phone, status, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
	`

	if v.CreatedAt.IsZero() {
		v.CreatedAt = time.Now().UTC()
	}
	if v.Status == "" {
		v.Status = model.VehicleStatusActive
	}

	_, err := r.pool.Exec(ctx, query, v.ID, v.VehicleNumber, v.DriverName, v.VehicleType, v.Phone, v.Status, v.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation
			return ErrDuplicateVehicle
		}
		return fmt.Errorf("failed to insert vehicle: %w", err)
	}

	return nil
}

func (r *postgresVehicleRepository) List(ctx context.Context) ([]model.Vehicle, error) {
	query := `
		SELECT id, vehicle_number, driver_name, vehicle_type, phone, status, created_at
		FROM vehicles
		ORDER BY created_at DESC
	`

	rows, err := r.pool.Query(ctx, query)
	if err != nil {
		return nil, fmt.Errorf("failed to query vehicles: %w", err)
	}
	defer rows.Close()

	vehicles := make([]model.Vehicle, 0)
	for rows.Next() {
		var v model.Vehicle
		if err := rows.Scan(&v.ID, &v.VehicleNumber, &v.DriverName, &v.VehicleType, &v.Phone, &v.Status, &v.CreatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan vehicle row: %w", err)
		}
		vehicles = append(vehicles, v)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error during vehicle iteration: %w", err)
	}

	return vehicles, nil
}

func (r *postgresVehicleRepository) GetByID(ctx context.Context, id string) (*model.Vehicle, error) {
	query := `
		SELECT id, vehicle_number, driver_name, vehicle_type, phone, status, created_at
		FROM vehicles
		WHERE id = $1
	`

	var v model.Vehicle
	err := r.pool.QueryRow(ctx, query, id).Scan(
		&v.ID, &v.VehicleNumber, &v.DriverName, &v.VehicleType, &v.Phone, &v.Status, &v.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrVehicleNotFound
		}
		return nil, fmt.Errorf("failed to get vehicle by id: %w", err)
	}

	return &v, nil
}
