package handler

import (
	"encoding/json"
	"net/http"
	"time"

	"mapup-geofencing/internal/response"
	"mapup-geofencing/internal/service"
)

// GeofenceHandler handles HTTP requests for geofence operations
type GeofenceHandler struct {
	service service.GeofenceService
}

// NewGeofenceHandler creates a new GeofenceHandler
func NewGeofenceHandler(service service.GeofenceService) *GeofenceHandler {
	return &GeofenceHandler{service: service}
}

// Create handles POST /geofences
func (h *GeofenceHandler) Create(w http.ResponseWriter, r *http.Request) {
	start := time.Now()

	var input service.CreateGeofenceInput
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error(), start)
		return
	}

	result, err := h.service.Create(r.Context(), input)
	if err != nil {
		// Business validation or geometry errors return 400
		response.Error(w, http.StatusBadRequest, err.Error(), start)
		return
	}

	response.JSON(w, http.StatusCreated, result, start)
}

// List handles GET /geofences
func (h *GeofenceHandler) List(w http.ResponseWriter, r *http.Request) {
	start := time.Now()

	categoryFilter := r.URL.Query().Get("category")

	geofences, err := h.service.List(r.Context(), categoryFilter)
	if err != nil {
		response.Error(w, http.StatusInternalServerError, "failed to list geofences: "+err.Error(), start)
		return
	}

	response.JSON(w, http.StatusOK, map[string]any{
		"geofences": geofences,
	}, start)
}
