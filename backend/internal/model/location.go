package model

import "time"

// VehicleLocation represents a single GPS ping record
type VehicleLocation struct {
	ID         int64     `json:"id"`
	VehicleID  string    `json:"vehicle_id"`
	Latitude   float64   `json:"latitude"`
	Longitude  float64   `json:"longitude"`
	RecordedAt time.Time `json:"recorded_at"`
	CreatedAt  time.Time `json:"created_at"`
}

// CurrentGeofenceStatus represents a geofence currently containing the vehicle
type CurrentGeofenceStatus struct {
	GeofenceID   string `json:"geofence_id"`
	GeofenceName string `json:"geofence_name"`
	Status       string `json:"status,omitempty"`   // e.g. "inside" for POST /vehicles/location response
	Category     string `json:"category,omitempty"` // for GET /vehicles/location/{id} response
}
