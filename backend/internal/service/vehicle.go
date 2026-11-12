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

// RegisterVehicleInput represents the request payload for POST /vehicles
type RegisterVehicleInput struct {
	VehicleNumber string `json:"vehicle_number"`
	DriverName    string `json:"driver_name"`
	VehicleType   string `json:"vehicle_type"`
	Phone         string `json:"phone"`
}

// RegisterVehicleOutput represents the response payload for POST /vehicles
type RegisterVehicleOutput struct {
	ID            string    `json:"id"`
	VehicleNumber string    `json:"vehicle_number"`
	DriverName    string    `json:"driver_name"`
	VehicleType   string    `json:"vehicle_type"`
	Phone         string    `json:"phone"`
	Status        string    `json:"status"`
	CreatedAt     time.Time `json:"created_at"`
}

// VehicleService handles business logic for vehicles
type VehicleService interface {
	Register(ctx context.Context, input RegisterVehicleInput) (*RegisterVehicleOutput, error)
	List(ctx context.Context) ([]model.Vehicle, error)
}

type vehicleService struct {
	repo repository.VehicleRepository
}

// NewVehicleService creates a new VehicleService
func NewVehicleService(repo repository.VehicleRepository) VehicleService {
	return &vehicleService{repo: repo}
}

func (s *vehicleService) Register(ctx context.Context, input RegisterVehicleInput) (*RegisterVehicleOutput, error) {
	vNum := strings.TrimSpace(input.VehicleNumber)
	dName := strings.TrimSpace(input.DriverName)
	vType := strings.TrimSpace(input.VehicleType)
	phone := strings.TrimSpace(input.Phone)

	if err := validator.ValidateVehicle(vNum, dName, vType, phone); err != nil {
		return nil, err
	}

	vehID := id.NewVehicleID()
	v := &model.Vehicle{
		ID:            vehID,
		VehicleNumber: vNum,
		DriverName:    dName,
		VehicleType:   vType,
		Phone:         phone,
		Status:        model.VehicleStatusActive,
		CreatedAt:     time.Now().UTC(),
	}

	if err := s.repo.Create(ctx, v); err != nil {
		return nil, err
	}

	return &RegisterVehicleOutput{
		ID:            v.ID,
		VehicleNumber: v.VehicleNumber,
		DriverName:    v.DriverName,
		VehicleType:   v.VehicleType,
		Phone:         v.Phone,
		Status:        v.Status,
		CreatedAt:     v.CreatedAt,
	}, nil
}

func (s *vehicleService) List(ctx context.Context) ([]model.Vehicle, error) {
	return s.repo.List(ctx)
}
