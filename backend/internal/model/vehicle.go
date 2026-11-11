package model

import "time"

// Vehicle status constants
const (
	VehicleStatusActive   = "active"
	VehicleStatusInactive = "inactive"
)

// Vehicle represents a registered fleet vehicle
type Vehicle struct {
	ID            string    `json:"id"`
	VehicleNumber string    `json:"vehicle_number"`
	DriverName    string    `json:"driver_name"`
	VehicleType   string    `json:"vehicle_type"`
	Phone         string    `json:"phone"`
	Status        string    `json:"status"`
	CreatedAt     time.Time `json:"created_at"`
}
