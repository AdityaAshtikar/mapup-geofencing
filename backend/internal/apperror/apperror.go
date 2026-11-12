package apperror

import "errors"

// ValidationError indicates a client input validation failure (HTTP 400)
type ValidationError struct {
	Message string
}

func (e *ValidationError) Error() string {
	return e.Message
}

// NewValidationError constructs a new ValidationError
func NewValidationError(msg string) error {
	return &ValidationError{Message: msg}
}

var (
	// ErrDuplicateVehicle is returned when vehicle_number constraint is violated (HTTP 409)
	ErrDuplicateVehicle = errors.New("vehicle with this vehicle_number already exists")

	// ErrDuplicateAlertRule is returned when the same alert rule already exists (HTTP 409)
	ErrDuplicateAlertRule = errors.New("alert rule already exists")

	// ErrNotFound is returned when a requested resource does not exist (HTTP 404)
	ErrNotFound = errors.New("resource not found")
)
