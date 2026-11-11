package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/response"
	"mapup-geofencing/internal/service"
)

// LocationHandler handles HTTP requests for vehicle location tracking and retrieval
type LocationHandler struct {
	service service.LocationService
}

// NewLocationHandler creates a new LocationHandler
func NewLocationHandler(service service.LocationService) *LocationHandler {
	return &LocationHandler{service: service}
}

// UpdateLocation handles POST /vehicles/location
func (h *LocationHandler) UpdateLocation(w http.ResponseWriter, r *http.Request) {
	start := time.Now()

	var input service.UpdateLocationInput
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error(), start)
		return
	}

	result, err := h.service.UpdateLocation(r.Context(), input)
	if err != nil {
		var valErr *apperror.ValidationError
		if errors.As(err, &valErr) {
			response.Error(w, http.StatusBadRequest, valErr.Error(), start)
			return
		}
		if errors.Is(err, apperror.ErrNotFound) {
			response.Error(w, http.StatusNotFound, "vehicle not found", start)
			return
		}
		response.Error(w, http.StatusInternalServerError, "failed to update vehicle location", start)
		return
	}

	response.JSON(w, http.StatusOK, result, start)
}

// GetLocation handles GET /vehicles/location/{vehicle_id}
func (h *LocationHandler) GetLocation(w http.ResponseWriter, r *http.Request) {
	start := time.Now()

	vehicleID := chi.URLParam(r, "vehicle_id")

	result, err := h.service.GetVehicleLocation(r.Context(), vehicleID)
	if err != nil {
		if errors.Is(err, apperror.ErrNotFound) {
			response.Error(w, http.StatusNotFound, "vehicle not found", start)
			return
		}
		var valErr *apperror.ValidationError
		if errors.As(err, &valErr) {
			response.Error(w, http.StatusBadRequest, valErr.Error(), start)
			return
		}
		response.Error(w, http.StatusInternalServerError, "failed to get vehicle location", start)
		return
	}

	response.JSON(w, http.StatusOK, result, start)
}
