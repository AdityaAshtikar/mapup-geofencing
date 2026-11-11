package model

import "time"

// Category constants as defined in the assignment README
const (
	CategoryDeliveryZone   = "delivery_zone"
	CategoryRestrictedZone = "restricted_zone"
	CategoryTollZone       = "toll_zone"
	CategoryCustomerArea   = "customer_area"
)

// ValidCategories contains the set of allowed geofence categories
var ValidCategories = map[string]bool{
	CategoryDeliveryZone:   true,
	CategoryRestrictedZone: true,
	CategoryTollZone:       true,
	CategoryCustomerArea:   true,
}

// Geofence represents a defined geographic boundary
type Geofence struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Description string      `json:"description,omitempty"`
	Coordinates [][]float64 `json:"coordinates"` // [ [latitude, longitude], ... ] in API
	Category    string      `json:"category"`
	CreatedAt   time.Time   `json:"created_at"`
}
