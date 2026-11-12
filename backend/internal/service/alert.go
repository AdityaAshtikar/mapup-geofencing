package service

import (
	"context"
	"log"
	"strings"
	"sync"
	"time"

	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/id"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/repository"
)

const (
	defaultViolationLimit = 50
	maxViolationLimit     = 500
	alertDispatchCapacity = 128
)

type ConfigureAlertInput struct {
	GeofenceID string  `json:"geofence_id"`
	VehicleID  *string `json:"vehicle_id"`
	EventType  string  `json:"event_type"`
}

type ConfigureAlertOutput struct {
	AlertID       string    `json:"alert_id"`
	GeofenceID    string    `json:"geofence_id"`
	GeofenceName  string    `json:"geofence_name"`
	VehicleID     *string   `json:"vehicle_id"`
	VehicleNumber *string   `json:"vehicle_number"`
	EventType     string    `json:"event_type"`
	Status        string    `json:"status"`
	CreatedAt     time.Time `json:"created_at"`
}

type ViolationHistoryInput struct {
	VehicleID  string
	GeofenceID string
	StartDate  string
	EndDate    string
	Limit      int
}

type ViolationHistoryOutput struct {
	Violations []model.Violation `json:"violations"`
	TotalCount int               `json:"total_count"`
}

// AlertService provides alert-rule operations and violation history.
type AlertService interface {
	Configure(ctx context.Context, input ConfigureAlertInput) (*ConfigureAlertOutput, error)
	List(ctx context.Context, geofenceID, vehicleID string) ([]model.AlertRule, error)
	History(ctx context.Context, input ViolationHistoryInput) (*ViolationHistoryOutput, error)
}

// AlertPublisher queues events for the WebSocket hub without waiting on clients.
type AlertPublisher interface {
	Publish(event model.AlertEvent) bool
}

type AlertManager struct {
	rules     repository.AlertRepository
	history   repository.ViolationRepository
	publisher AlertPublisher
	dispatch  chan []model.Violation
	stop      chan struct{}
	closeOnce sync.Once
	workers   sync.WaitGroup
}

func NewAlertService(rules repository.AlertRepository, history repository.ViolationRepository, publisher AlertPublisher) *AlertManager {
	manager := &AlertManager{
		rules:     rules,
		history:   history,
		publisher: publisher,
		dispatch:  make(chan []model.Violation, alertDispatchCapacity),
		stop:      make(chan struct{}),
	}
	manager.workers.Add(1)
	go manager.dispatchLoop()
	return manager
}

func (s *AlertManager) Configure(ctx context.Context, input ConfigureAlertInput) (*ConfigureAlertOutput, error) {
	geofenceID := strings.TrimSpace(input.GeofenceID)
	if geofenceID == "" {
		return nil, apperror.NewValidationError("geofence_id is required and cannot be empty")
	}
	eventType := strings.TrimSpace(input.EventType)
	if !model.ValidEventTypes[eventType] {
		return nil, apperror.NewValidationError("event_type must be one of entry, exit, both")
	}

	var vehicleID *string
	if input.VehicleID != nil {
		trimmed := strings.TrimSpace(*input.VehicleID)
		if trimmed != "" {
			vehicleID = &trimmed
		}
	}

	rule := &model.AlertRule{
		ID:         id.NewAlertID(),
		GeofenceID: geofenceID,
		VehicleID:  vehicleID,
		EventType:  eventType,
		Status:     "active",
		CreatedAt:  time.Now().UTC(),
	}
	created, err := s.rules.Create(ctx, rule)
	if err != nil {
		return nil, err
	}
	return &ConfigureAlertOutput{
		AlertID:       created.ID,
		GeofenceID:    created.GeofenceID,
		GeofenceName:  created.GeofenceName,
		VehicleID:     created.VehicleID,
		VehicleNumber: created.VehicleNumber,
		EventType:     created.EventType,
		Status:        created.Status,
		CreatedAt:     created.CreatedAt,
	}, nil
}

func (s *AlertManager) List(ctx context.Context, geofenceID, vehicleID string) ([]model.AlertRule, error) {
	return s.rules.List(ctx, strings.TrimSpace(geofenceID), strings.TrimSpace(vehicleID))
}

func (s *AlertManager) History(ctx context.Context, input ViolationHistoryInput) (*ViolationHistoryOutput, error) {
	limit := input.Limit
	if limit == 0 {
		limit = defaultViolationLimit
	}
	if limit < 1 {
		return nil, apperror.NewValidationError("limit must be a positive integer")
	}
	if limit > maxViolationLimit {
		limit = maxViolationLimit
	}

	filters := repository.ViolationFilters{
		VehicleID:  strings.TrimSpace(input.VehicleID),
		GeofenceID: strings.TrimSpace(input.GeofenceID),
		Limit:      limit,
	}
	if strings.TrimSpace(input.StartDate) != "" {
		startDate, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(input.StartDate))
		if err != nil {
			return nil, apperror.NewValidationError("start_date must be a valid ISO 8601 timestamp")
		}
		filters.StartDate = &startDate
	}
	if strings.TrimSpace(input.EndDate) != "" {
		endDate, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(input.EndDate))
		if err != nil {
			return nil, apperror.NewValidationError("end_date must be a valid ISO 8601 timestamp")
		}
		filters.EndDate = &endDate
	}
	if filters.StartDate != nil && filters.EndDate != nil && filters.StartDate.After(*filters.EndDate) {
		return nil, apperror.NewValidationError("start_date must not be after end_date")
	}

	violations, totalCount, err := s.history.ListHistory(ctx, filters)
	if err != nil {
		return nil, err
	}
	return &ViolationHistoryOutput{Violations: violations, TotalCount: totalCount}, nil
}

// DispatchViolations queues already-committed events for rule matching and WebSocket delivery.
func (s *AlertManager) DispatchViolations(violations []model.Violation) {
	if len(violations) == 0 {
		return
	}
	batch := append([]model.Violation(nil), violations...)
	select {
	case <-s.stop:
		log.Printf("alert dispatch skipped during shutdown for %d persisted violations", len(batch))
	case s.dispatch <- batch:
	default:
		log.Printf("alert dispatch queue full; real-time notifications dropped for %d persisted violations", len(batch))
	}
}

func (s *AlertManager) dispatchLoop() {
	defer s.workers.Done()
	for {
		select {
		case <-s.stop:
			return
		case batch := <-s.dispatch:
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			events, err := s.rules.MatchingEvents(ctx, batch)
			cancel()
			if err != nil {
				log.Printf("failed to match persisted violations to alert rules: %v", err)
				continue
			}
			for _, event := range events {
				if s.publisher != nil {
					s.publisher.Publish(event)
				}
			}
		}
	}
}

func (s *AlertManager) Close() {
	s.closeOnce.Do(func() { close(s.stop) })
	s.workers.Wait()
}
