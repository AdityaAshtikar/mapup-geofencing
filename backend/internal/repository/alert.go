package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/id"
	"mapup-geofencing/internal/model"
)

// AlertRepository stores rules and finds persisted transitions matching active rules.
type AlertRepository interface {
	Create(ctx context.Context, rule *model.AlertRule) (*model.AlertRule, error)
	List(ctx context.Context, geofenceID, vehicleID string) ([]model.AlertRule, error)
	MatchingEvents(ctx context.Context, violations []model.Violation) ([]model.AlertEvent, error)
}

type postgresAlertRepository struct {
	pool *pgxpool.Pool
}

func NewAlertRepository(pool *pgxpool.Pool) AlertRepository {
	return &postgresAlertRepository{pool: pool}
}

func (r *postgresAlertRepository) Create(ctx context.Context, rule *model.AlertRule) (*model.AlertRule, error) {
	var vehicleID any
	if rule.VehicleID != nil {
		vehicleID = *rule.VehicleID
	}

	var created model.AlertRule
	err := r.pool.QueryRow(ctx, `
		WITH inserted AS (
			INSERT INTO alert_rules (id, geofence_id, vehicle_id, event_type, status, created_at)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING id, geofence_id, vehicle_id, event_type, status, created_at
		)
		SELECT inserted.id, inserted.geofence_id, g.name,
		       inserted.vehicle_id, v.vehicle_number,
		       inserted.event_type, inserted.status, inserted.created_at
		FROM inserted
		JOIN geofences g ON g.id = inserted.geofence_id
		LEFT JOIN vehicles v ON v.id = inserted.vehicle_id
	`, rule.ID, rule.GeofenceID, vehicleID, rule.EventType, rule.Status, rule.CreatedAt).Scan(
		&created.ID, &created.GeofenceID, &created.GeofenceName,
		&created.VehicleID, &created.VehicleNumber,
		&created.EventType, &created.Status, &created.CreatedAt,
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) {
			switch {
			case pgErr.Code == "23505" && pgErr.ConstraintName == "uq_alert_rule":
				return nil, apperror.ErrDuplicateAlertRule
			case pgErr.Code == "23503":
				return nil, apperror.ErrNotFound
			}
		}
		return nil, fmt.Errorf("failed to create alert rule: %w", err)
	}
	return &created, nil
}

func (r *postgresAlertRepository) List(ctx context.Context, geofenceID, vehicleID string) ([]model.AlertRule, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT ar.id, ar.geofence_id, g.name, ar.vehicle_id, v.vehicle_number,
		       ar.event_type, ar.status, ar.created_at
		FROM alert_rules ar
	JOIN geofences g ON g.id = ar.geofence_id
	LEFT JOIN vehicles v ON v.id = ar.vehicle_id
	WHERE ($1 = '' OR ar.geofence_id = $1)
	  AND ($2 = '' OR ar.vehicle_id = $2 OR ar.vehicle_id IS NULL)
	ORDER BY ar.created_at DESC, ar.id
	`, geofenceID, vehicleID)
	if err != nil {
		return nil, fmt.Errorf("failed to query alert rules: %w", err)
	}
	defer rows.Close()

	rules := make([]model.AlertRule, 0)
	for rows.Next() {
		var rule model.AlertRule
		if err := rows.Scan(&rule.ID, &rule.GeofenceID, &rule.GeofenceName, &rule.VehicleID, &rule.VehicleNumber,
			&rule.EventType, &rule.Status, &rule.CreatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan alert rule: %w", err)
		}
		rules = append(rules, rule)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error during alert rule iteration: %w", err)
	}
	return rules, nil
}

func (r *postgresAlertRepository) MatchingEvents(ctx context.Context, violations []model.Violation) ([]model.AlertEvent, error) {
	if len(violations) == 0 {
		return []model.AlertEvent{}, nil
	}
	violationIDs := make([]string, 0, len(violations))
	for _, violation := range violations {
		violationIDs = append(violationIDs, violation.ID)
	}

	rows, err := r.pool.Query(ctx, `
		SELECT v.event_type, v.timestamp,
		       vh.id, vh.vehicle_number, vh.driver_name,
		       g.id, g.name, g.category,
		       v.latitude, v.longitude
		FROM violations v
	JOIN vehicles vh ON vh.id = v.vehicle_id
	JOIN geofences g ON g.id = v.geofence_id
	WHERE v.id = ANY($1::text[])
	  AND (
	      g.category = 'restricted_zone'
	      OR EXISTS (
	          SELECT 1
	          FROM alert_rules ar
	          WHERE ar.geofence_id = v.geofence_id
	            AND ar.status = 'active'
	            AND (ar.vehicle_id IS NULL OR ar.vehicle_id = v.vehicle_id)
	            AND (ar.event_type = 'both' OR ar.event_type = v.event_type)
	      )
	  )
	ORDER BY v.timestamp, v.id
	`, violationIDs)
	if err != nil {
		return nil, fmt.Errorf("failed to match persisted violations to alert rules: %w", err)
	}
	defer rows.Close()

	events := make([]model.AlertEvent, 0)
	for rows.Next() {
		var event model.AlertEvent
		event.EventID = id.NewEventID()
		if err := rows.Scan(&event.EventType, &event.Timestamp,
			&event.Vehicle.VehicleID, &event.Vehicle.VehicleNumber, &event.Vehicle.DriverName,
			&event.Geofence.GeofenceID, &event.Geofence.GeofenceName, &event.Geofence.Category,
			&event.Location.Latitude, &event.Location.Longitude); err != nil {
			return nil, fmt.Errorf("failed to scan matching alert event: %w", err)
		}
		events = append(events, event)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error during matching alert event iteration: %w", err)
	}
	return events, nil
}

// ViolationFilters contains the supported history query filters.
type ViolationFilters struct {
	VehicleID  string
	GeofenceID string
	StartDate  *time.Time
	EndDate    *time.Time
	Limit      int
}

// ViolationRepository reads persisted transition history.
type ViolationRepository interface {
	ListHistory(ctx context.Context, filters ViolationFilters) ([]model.Violation, int, error)
}

type postgresViolationRepository struct {
	pool *pgxpool.Pool
}

func NewViolationRepository(pool *pgxpool.Pool) ViolationRepository {
	return &postgresViolationRepository{pool: pool}
}

func violationWhere(filters ViolationFilters) (string, []any) {
	conditions := make([]string, 0, 4)
	args := make([]any, 0, 4)
	add := func(condition string, value any) {
		args = append(args, value)
		conditions = append(conditions, fmt.Sprintf(condition, len(args)))
	}
	if filters.VehicleID != "" {
		add("v.vehicle_id = $%d", filters.VehicleID)
	}
	if filters.GeofenceID != "" {
		add("v.geofence_id = $%d", filters.GeofenceID)
	}
	if filters.StartDate != nil {
		add("v.timestamp >= $%d", *filters.StartDate)
	}
	if filters.EndDate != nil {
		add("v.timestamp <= $%d", *filters.EndDate)
	}
	if len(conditions) == 0 {
		return "", args
	}
	where := " WHERE " + conditions[0]
	for _, condition := range conditions[1:] {
		where += " AND " + condition
	}
	return where, args
}

func (r *postgresViolationRepository) ListHistory(ctx context.Context, filters ViolationFilters) ([]model.Violation, int, error) {
	where, args := violationWhere(filters)
	var totalCount int
	if err := r.pool.QueryRow(ctx, `SELECT count(*) FROM violations v`+where, args...).Scan(&totalCount); err != nil {
		return nil, 0, fmt.Errorf("failed to count violation history: %w", err)
	}

	listArgs := append(append([]any(nil), args...), filters.Limit)
	limitPlaceholder := len(listArgs)
	rows, err := r.pool.Query(ctx, `
		SELECT v.id, v.vehicle_id, vh.vehicle_number, v.geofence_id, g.name,
		       v.event_type, v.latitude, v.longitude, v.timestamp
		FROM violations v
	JOIN vehicles vh ON vh.id = v.vehicle_id
	JOIN geofences g ON g.id = v.geofence_id
	`+where+fmt.Sprintf(" ORDER BY v.timestamp DESC, v.id DESC LIMIT $%d", limitPlaceholder), listArgs...)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to query violation history: %w", err)
	}
	defer rows.Close()

	violations := make([]model.Violation, 0)
	for rows.Next() {
		var violation model.Violation
		if err := rows.Scan(&violation.ID, &violation.VehicleID, &violation.VehicleNumber,
			&violation.GeofenceID, &violation.GeofenceName, &violation.EventType,
			&violation.Latitude, &violation.Longitude, &violation.Timestamp); err != nil {
			return nil, 0, fmt.Errorf("failed to scan violation history: %w", err)
		}
		violations = append(violations, violation)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("error during violation history iteration: %w", err)
	}
	return violations, totalCount, nil
}
