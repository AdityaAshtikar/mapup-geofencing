package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/response"
	"mapup-geofencing/internal/service"
)

type AlertHandler struct {
	service service.AlertService
}

func NewAlertHandler(alertService service.AlertService) *AlertHandler {
	return &AlertHandler{service: alertService}
}

func (h *AlertHandler) Configure(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	var input service.ConfigureAlertInput
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error(), start)
		return
	}

	result, err := h.service.Configure(r.Context(), input)
	if err != nil {
		writeAlertError(w, err, "failed to configure alert", start)
		return
	}
	response.JSON(w, http.StatusCreated, result, start)
}

func (h *AlertHandler) List(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	rules, err := h.service.List(r.Context(), r.URL.Query().Get("geofence_id"), r.URL.Query().Get("vehicle_id"))
	if err != nil {
		response.Error(w, http.StatusInternalServerError, "failed to list alerts", start)
		return
	}
	response.JSON(w, http.StatusOK, map[string]any{"alerts": rules}, start)
}

func (h *AlertHandler) History(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	query := r.URL.Query()
	input := service.ViolationHistoryInput{
		VehicleID:  query.Get("vehicle_id"),
		GeofenceID: query.Get("geofence_id"),
		StartDate:  query.Get("start_date"),
		EndDate:    query.Get("end_date"),
	}
	if rawLimit := query.Get("limit"); rawLimit != "" {
		limit, err := strconv.Atoi(rawLimit)
		if err != nil || limit < 1 {
			response.Error(w, http.StatusBadRequest, "limit must be a positive integer", start)
			return
		}
		input.Limit = limit
	}

	result, err := h.service.History(r.Context(), input)
	if err != nil {
		writeAlertError(w, err, "failed to get violation history", start)
		return
	}
	response.JSON(w, http.StatusOK, result, start)
}

func writeAlertError(w http.ResponseWriter, err error, internalMessage string, start time.Time) {
	var validationErr *apperror.ValidationError
	switch {
	case errors.As(err, &validationErr):
		response.Error(w, http.StatusBadRequest, validationErr.Error(), start)
	case errors.Is(err, apperror.ErrNotFound):
		response.Error(w, http.StatusNotFound, err.Error(), start)
	case errors.Is(err, apperror.ErrDuplicateAlertRule):
		response.Error(w, http.StatusConflict, err.Error(), start)
	default:
		response.Error(w, http.StatusInternalServerError, internalMessage, start)
	}
}
