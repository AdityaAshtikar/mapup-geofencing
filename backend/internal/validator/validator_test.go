package validator_test

import (
	"testing"

	"mapup-geofencing/internal/validator"
)

func TestValidateGeofenceValid(t *testing.T) {
	coords := [][]float64{
		{37.7749, -122.4194},
		{37.7849, -122.4194},
		{37.7849, -122.4094},
		{37.7749, -122.4094},
		{37.7749, -122.4194},
	}

	err := validator.ValidateGeofence("Valid Zone", "delivery_zone", coords)
	if err != nil {
		t.Fatalf("expected valid geofence, got error: %v", err)
	}
}

func TestValidateGeofenceInvalidCategory(t *testing.T) {
	coords := [][]float64{
		{37.7749, -122.4194},
		{37.7849, -122.4194},
		{37.7849, -122.4094},
		{37.7749, -122.4094},
		{37.7749, -122.4194},
	}

	err := validator.ValidateGeofence("Zone", "non_existent_category", coords)
	if err == nil {
		t.Fatal("expected error for invalid category, got nil")
	}
}

func TestValidateGeofenceNotClosed(t *testing.T) {
	coords := [][]float64{
		{37.7749, -122.4194},
		{37.7849, -122.4194},
		{37.7849, -122.4094},
		{37.7749, -122.4094},
	} // First != Last

	err := validator.ValidateGeofence("Zone", "delivery_zone", coords)
	if err == nil {
		t.Fatal("expected error for unclosed polygon, got nil")
	}
}

func TestValidateGeofenceTooFewPoints(t *testing.T) {
	coords := [][]float64{
		{37.7749, -122.4194},
		{37.7849, -122.4194},
		{37.7749, -122.4194},
	} // only 3 points

	err := validator.ValidateGeofence("Zone", "delivery_zone", coords)
	if err == nil {
		t.Fatal("expected error for less than 4 points, got nil")
	}
}

func TestValidateGeofenceInvalidCoordinates(t *testing.T) {
	// Latitude > 90
	coords := [][]float64{
		{95.0, -122.4194},
		{37.7849, -122.4194},
		{37.7849, -122.4094},
		{95.0, -122.4194},
	}

	err := validator.ValidateGeofence("Zone", "delivery_zone", coords)
	if err == nil {
		t.Fatal("expected error for latitude > 90, got nil")
	}

	// Longitude > 180
	coordsLng := [][]float64{
		{37.7749, 185.0},
		{37.7849, 185.0},
		{37.7849, -122.4094},
		{37.7749, 185.0},
	}

	err = validator.ValidateGeofence("Zone", "delivery_zone", coordsLng)
	if err == nil {
		t.Fatal("expected error for longitude > 180, got nil")
	}
}

func TestValidateVehicleValid(t *testing.T) {
	err := validator.ValidateVehicle("KA-01-AB-1234", "John Doe", "truck", "+1234567890")
	if err != nil {
		t.Fatalf("expected valid vehicle, got error: %v", err)
	}
}

func TestValidateVehicleMissingFields(t *testing.T) {
	if err := validator.ValidateVehicle("", "John Doe", "truck", "+1234567890"); err == nil {
		t.Fatal("expected error for empty vehicle_number")
	}
	if err := validator.ValidateVehicle("KA-01-AB-1234", "", "truck", "+1234567890"); err == nil {
		t.Fatal("expected error for empty driver_name")
	}
	if err := validator.ValidateVehicle("KA-01-AB-1234", "John Doe", "", "+1234567890"); err == nil {
		t.Fatal("expected error for empty vehicle_type")
	}
	if err := validator.ValidateVehicle("KA-01-AB-1234", "John Doe", "truck", ""); err == nil {
		t.Fatal("expected error for empty phone")
	}
}
