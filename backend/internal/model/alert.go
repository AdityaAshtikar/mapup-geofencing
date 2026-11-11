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
	GeofenceName  string    `json:"geofence_name,omitempty"`
	VehicleID     *string   `json:"vehicle_id"` // nil means applies to all vehicles
	VehicleNumber *string   `json:"vehicle_number,omitempty"`
	EventType     string    `json:"event_type"`
	Status        string    `json:"status"`
	CreatedAt     time.Time `json:"created_at"`
}
