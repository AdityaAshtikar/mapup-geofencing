package service

import (
	"context"
	"strings"
	"time"

	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/repository"
	"mapup-geofencing/internal/validator"
)

// UpdateLocationInput represents the payload for POST /vehicles/location
type UpdateLocationInput struct {
	VehicleID string  `json:"vehicle_id"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	Timestamp string  `json:"timestamp"`
}

// UpdateLocationOutput represents the response for POST /vehicles/location
type UpdateLocationOutput struct {
	VehicleID        string                        `json:"vehicle_id"`
	LocationUpdated  bool                          `json:"location_updated"`
	CurrentGeofences []model.CurrentGeofenceStatus `json:"current_geofences"`
	Violations       []model.Violation             `json:"-"`
}

// CurrentLocationInfo represents current coordinates and timestamp in GET /vehicles/location/{id}
type CurrentLocationInfo struct {
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	Timestamp string  `json:"timestamp"`
}

// GetVehicleLocationOutput represents the response for GET /vehicles/location/{vehicle_id}
type GetVehicleLocationOutput struct {
	VehicleID        string                        `json:"vehicle_id"`
	VehicleNumber    string                        `json:"vehicle_number"`
	CurrentLocation  *CurrentLocationInfo          `json:"current_location"`
	CurrentGeofences []model.CurrentGeofenceStatus `json:"current_geofences"`
}

// LocationService defines the business logic for tracking vehicle locations
type LocationService interface {
	UpdateLocation(ctx context.Context, input UpdateLocationInput) (*UpdateLocationOutput, error)
	GetVehicleLocation(ctx context.Context, vehicleID string) (*GetVehicleLocationOutput, error)
}

type locationService struct {
	repo repository.LocationRepository
}

// NewLocationService creates a new LocationService
func NewLocationService(repo repository.LocationRepository) LocationService {
	return &locationService{repo: repo}
}

func (s *locationService) UpdateLocation(ctx context.Context, input UpdateLocationInput) (*UpdateLocationOutput, error) {
	vID := strings.TrimSpace(input.VehicleID)

	recordedAt, err := validator.ValidateLocationUpdate(vID, input.Latitude, input.Longitude, input.Timestamp)
	if err != nil {
		return nil, err
	}

	currentGeos, violations, err := s.repo.UpdateLocation(ctx, vID, input.Latitude, input.Longitude, recordedAt)
	if err != nil {
		return nil, err
	}

	if currentGeos == nil {
		currentGeos = []model.CurrentGeofenceStatus{}
	}

	return &UpdateLocationOutput{
		VehicleID:        vID,
		LocationUpdated:  true,
		CurrentGeofences: currentGeos,
		Violations:       violations,
	}, nil
}

func (s *locationService) GetVehicleLocation(ctx context.Context, vehicleID string) (*GetVehicleLocationOutput, error) {
	vID := strings.TrimSpace(vehicleID)
	if vID == "" {
		return nil, apperror.NewValidationError("vehicle_id is required and cannot be empty")
	}

	vNum, latestLoc, currentGeos, err := s.repo.GetVehicleLocation(ctx, vID)
	if err != nil {
		return nil, err
	}

	var locInfo *CurrentLocationInfo
	if latestLoc != nil {
		locInfo = &CurrentLocationInfo{
			Latitude:  latestLoc.Latitude,
			Longitude: latestLoc.Longitude,
			Timestamp: latestLoc.RecordedAt.Format(time.RFC3339),
		}
	}

	if currentGeos == nil {
		currentGeos = []model.CurrentGeofenceStatus{}
	}

	return &GetVehicleLocationOutput{
		VehicleID:        vID,
		VehicleNumber:    vNum,
		CurrentLocation:  locInfo,
		CurrentGeofences: currentGeos,
	}, nil
}
