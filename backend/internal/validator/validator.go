package validator

import (
	"errors"
	"strings"

	"mapup-geofencing/internal/model"
)

// ValidateGeofence validates input fields for creating a geofence according to README rules
func ValidateGeofence(name, category string, coords [][]float64) error {
	if strings.TrimSpace(name) == "" {
		return errors.New("name is required and cannot be empty")
	}

	if !model.ValidCategories[category] {
		return errors.New("invalid category: must be one of delivery_zone, restricted_zone, toll_zone, customer_area")
	}

	if len(coords) < 4 {
		return errors.New("coordinates must contain at least 4 points (3 unique + 1 closing point)")
	}

	for _, pt := range coords {
		if len(pt) != 2 {
			return errors.New("each coordinate must be an array of [latitude, longitude]")
		}
		lat, lng := pt[0], pt[1]
		if lat < -90 || lat > 90 {
			return errors.New("latitude must be between -90 and 90")
		}
		if lng < -180 || lng > 180 {
			return errors.New("longitude must be between -180 and 180")
		}
	}

	first := coords[0]
	last := coords[len(coords)-1]
	if first[0] != last[0] || first[1] != last[1] {
		return errors.New("polygon must be closed: first and last coordinates must be identical")
	}

	return nil
}

// ValidateVehicle validates input fields for registering a vehicle
func ValidateVehicle(vehicleNumber, driverName, vehicleType, phone string) error {
	if strings.TrimSpace(vehicleNumber) == "" {
		return errors.New("vehicle_number is required and cannot be empty")
	}
	if strings.TrimSpace(driverName) == "" {
		return errors.New("driver_name is required and cannot be empty")
	}
	if strings.TrimSpace(vehicleType) == "" {
		return errors.New("vehicle_type is required and cannot be empty")
	}
	if strings.TrimSpace(phone) == "" {
		return errors.New("phone is required and cannot be empty")
	}
	return nil
}
