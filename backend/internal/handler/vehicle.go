package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/response"
	"mapup-geofencing/internal/service"
)

// VehicleHandler handles HTTP requests for vehicle operations
type VehicleHandler struct {
	service service.VehicleService
}

// NewVehicleHandler creates a new VehicleHandler
func NewVehicleHandler(service service.VehicleService) *VehicleHandler {
	return &VehicleHandler{service: service}
}

// Create handles POST /vehicles
func (h *VehicleHandler) Create(w http.ResponseWriter, r *http.Request) {
	start := time.Now()

	var input service.RegisterVehicleInput
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error(), start)
		return
	}

	result, err := h.service.Register(r.Context(), input)
	if err != nil {
		var valErr *apperror.ValidationError
		if errors.As(err, &valErr) {
			response.Error(w, http.StatusBadRequest, valErr.Error(), start)
			return
		}
		if errors.Is(err, apperror.ErrDuplicateVehicle) {
			response.Error(w, http.StatusConflict, err.Error(), start)
			return
		}
		response.Error(w, http.StatusInternalServerError, "failed to register vehicle", start)
		return
	}

	response.JSON(w, http.StatusCreated, result, start)
}

// List handles GET /vehicles
func (h *VehicleHandler) List(w http.ResponseWriter, r *http.Request) {
	start := time.Now()

	vehicles, err := h.service.List(r.Context())
	if err != nil {
		response.Error(w, http.StatusInternalServerError, "failed to list vehicles", start)
		return
	}

	response.JSON(w, http.StatusOK, map[string]any{
		"vehicles": vehicles,
	}, start)
}
