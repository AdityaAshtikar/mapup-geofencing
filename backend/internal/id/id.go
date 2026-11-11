package id

import (
	gonanoid "github.com/matoous/go-nanoid/v2"
)

const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz"

// NewGeofenceID returns a new unique ID with prefix "geo_"
func NewGeofenceID() string {
	val, err := gonanoid.Generate(alphabet, 12)
	if err != nil {
		return "geo_fallback"
	}
	return "geo_" + val
}

// NewVehicleID returns a new unique ID with prefix "veh_"
func NewVehicleID() string {
	val, err := gonanoid.Generate(alphabet, 12)
	if err != nil {
		return "veh_fallback"
	}
	return "veh_" + val
}

// NewViolationID returns a new unique ID with prefix "viol_"
func NewViolationID() string {
	val, err := gonanoid.Generate(alphabet, 12)
	if err != nil {
		return "viol_fallback"
	}
	return "viol_" + val
}
