package validator

import (
	"strings"

	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/model"
)

// ValidateGeofence validates input fields for creating a geofence according to README rules
func ValidateGeofence(name, category string, coords [][]float64) error {
	if strings.TrimSpace(name) == "" {
		return apperror.NewValidationError("name is required and cannot be empty")
	}

	if !model.ValidCategories[category] {
		return apperror.NewValidationError("invalid category: must be one of delivery_zone, restricted_zone, toll_zone, customer_area")
	}

	if len(coords) < 4 {
		return apperror.NewValidationError("coordinates must contain at least 4 points (3 unique + 1 closing point)")
	}

	for _, pt := range coords {
		if len(pt) != 2 {
			return apperror.NewValidationError("each coordinate must be an array of [latitude, longitude]")
		}
		lat, lng := pt[0], pt[1]
		if lat < -90 || lat > 90 {
			return apperror.NewValidationError("latitude must be between -90 and 90")
		}
		if lng < -180 || lng > 180 {
			return apperror.NewValidationError("longitude must be between -180 and 180")
		}
	}

	first := coords[0]
	last := coords[len(coords)-1]
	if first[0] != last[0] || first[1] != last[1] {
		return apperror.NewValidationError("polygon must be closed: first and last coordinates must be identical")
	}

	// Validate at least 3 unique vertices (excluding the closing coordinate)
	uniqueVertices := make(map[[2]float64]struct{})
	for _, pt := range coords[:len(coords)-1] {
		uniqueVertices[[2]float64{pt[0], pt[1]}] = struct{}{}
	}
	if len(uniqueVertices) < 3 {
		return apperror.NewValidationError("polygon must contain at least 3 unique vertices (excluding closing coordinate)")
	}

	return nil
}

// ValidateVehicle validates input fields for registering a vehicle
func ValidateVehicle(vehicleNumber, driverName, vehicleType, phone string) error {
	if strings.TrimSpace(vehicleNumber) == "" {
		return apperror.NewValidationError("vehicle_number is required and cannot be empty")
	}
	if strings.TrimSpace(driverName) == "" {
		return apperror.NewValidationError("driver_name is required and cannot be empty")
	}
	if strings.TrimSpace(vehicleType) == "" {
		return apperror.NewValidationError("vehicle_type is required and cannot be empty")
	}
	if strings.TrimSpace(phone) == "" {
		return apperror.NewValidationError("phone is required and cannot be empty")
	}
	return nil
}
