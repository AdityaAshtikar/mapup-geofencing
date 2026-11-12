package service

import (
	"context"
	"strings"
	"time"

	"mapup-geofencing/internal/id"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/repository"
	"mapup-geofencing/internal/validator"
)

// CreateGeofenceInput represents the request payload for POST /geofences
type CreateGeofenceInput struct {
	Name        string      `json:"name"`
	Description string      `json:"description"`
	Coordinates [][]float64 `json:"coordinates"`
	Category    string      `json:"category"`
}

// CreateGeofenceOutput represents the response payload for POST /geofences
type CreateGeofenceOutput struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Description string      `json:"description"`
	Coordinates [][]float64 `json:"coordinates"`
	Category    string      `json:"category"`
	CreatedAt   time.Time   `json:"created_at"`
	Status      string      `json:"status"`
}

// GeofenceService handles business logic for geofences
type GeofenceService interface {
	Create(ctx context.Context, input CreateGeofenceInput) (*CreateGeofenceOutput, error)
	List(ctx context.Context, categoryFilter string) ([]model.Geofence, error)
}

type geofenceService struct {
	repo repository.GeofenceRepository
}

// NewGeofenceService creates a new GeofenceService
func NewGeofenceService(repo repository.GeofenceRepository) GeofenceService {
	return &geofenceService{repo: repo}
}

func (s *geofenceService) Create(ctx context.Context, input CreateGeofenceInput) (*CreateGeofenceOutput, error) {
	name := strings.TrimSpace(input.Name)
	category := strings.TrimSpace(input.Category)

	if err := validator.ValidateGeofence(name, category, input.Coordinates); err != nil {
		return nil, err
	}

	geoID := id.NewGeofenceID()
	g := &model.Geofence{
		ID:          geoID,
		Name:        name,
		Description: strings.TrimSpace(input.Description),
		Coordinates: input.Coordinates,
		Category:    category,
		CreatedAt:   time.Now().UTC(),
	}

	if err := s.repo.Create(ctx, g); err != nil {
		return nil, err
	}

	return &CreateGeofenceOutput{
		ID:          g.ID,
		Name:        g.Name,
		Description: g.Description,
		Coordinates: g.Coordinates,
		Category:    g.Category,
		CreatedAt:   g.CreatedAt,
		Status:      "active",
	}, nil
}

func (s *geofenceService) List(ctx context.Context, categoryFilter string) ([]model.Geofence, error) {
	return s.repo.List(ctx, strings.TrimSpace(categoryFilter))
}
