package model

import "time"

// Event type constants
const (
	EventTypeEntry = "entry"
	EventTypeExit  = "exit"
	EventTypeBoth  = "both"
)

// ValidEventTypes contains the set of allowed event types for alert configuration
var ValidEventTypes = map[string]bool{
	EventTypeEntry: true,
	EventTypeExit:  true,
	EventTypeBoth:  true,
}

// AlertRule represents a configured rule monitoring geofence events
type AlertRule struct {
	ID            string    `json:"alert_id"`
	GeofenceID    string    `json:"geofence_id"`
	GeofenceName  string    `json:"geofence_name"`
	VehicleID     *string   `json:"vehicle_id"` // nil means applies to all vehicles
	VehicleNumber *string   `json:"vehicle_number"`
	EventType     string    `json:"event_type"`
	Status        string    `json:"status"`
	CreatedAt     time.Time `json:"created_at"`
}

// AlertEvent is the WebSocket message sent for a transition matching an active rule.
type AlertEvent struct {
	EventID   string        `json:"event_id"`
	EventType string        `json:"event_type"`
	Timestamp time.Time     `json:"timestamp"`
	Vehicle   AlertVehicle  `json:"vehicle"`
	Geofence  AlertGeofence `json:"geofence"`
	Location  AlertLocation `json:"location"`
}

type AlertVehicle struct {
	VehicleID     string `json:"vehicle_id"`
	VehicleNumber string `json:"vehicle_number"`
	DriverName    string `json:"driver_name"`
}

type AlertGeofence struct {
	GeofenceID   string `json:"geofence_id"`
	GeofenceName string `json:"geofence_name"`
	Category     string `json:"category"`
}

type AlertLocation struct {
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}
