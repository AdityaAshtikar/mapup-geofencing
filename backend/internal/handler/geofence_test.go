package handler_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/handler"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/service"
)

type mockGeofenceService struct {
	createFunc func(ctx context.Context, input service.CreateGeofenceInput) (*service.CreateGeofenceOutput, error)
	listFunc   func(ctx context.Context, categoryFilter string) ([]model.Geofence, error)
}

func (m *mockGeofenceService) Create(ctx context.Context, input service.CreateGeofenceInput) (*service.CreateGeofenceOutput, error) {
	if m.createFunc != nil {
		return m.createFunc(ctx, input)
	}
	return nil, nil
}

func (m *mockGeofenceService) List(ctx context.Context, categoryFilter string) ([]model.Geofence, error) {
	if m.listFunc != nil {
		return m.listFunc(ctx, categoryFilter)
	}
	return nil, nil
}

func TestGeofenceHandlerCreateSuccess(t *testing.T) {
	mockSvc := &mockGeofenceService{
		createFunc: func(ctx context.Context, input service.CreateGeofenceInput) (*service.CreateGeofenceOutput, error) {
			return &service.CreateGeofenceOutput{
				ID:          "geo_123",
				Name:        input.Name,
				Description: input.Description,
				Coordinates: input.Coordinates,
				Category:    input.Category,
				CreatedAt:   time.Date(2025, 1, 15, 10, 30, 0, 0, time.UTC),
				Status:      "active",
			}, nil
		},
	}

	h := handler.NewGeofenceHandler(mockSvc)

	body := service.CreateGeofenceInput{
		Name: "Downtown Delivery Zone",
		Coordinates: [][]float64{
			{37.7749, -122.4194},
			{37.7849, -122.4194},
			{37.7849, -122.4094},
			{37.7749, -122.4094},
			{37.7749, -122.4194},
		},
		Category: "delivery_zone",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/geofences", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.Create(w, req)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected status 201, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if res["id"] != "geo_123" {
		t.Errorf("expected id geo_123, got %v", res["id"])
	}
	if res["name"] != "Downtown Delivery Zone" {
		t.Errorf("expected name Downtown Delivery Zone, got %v", res["name"])
	}
	if res["status"] != "active" {
		t.Errorf("expected status active, got %v", res["status"])
	}
	for _, field := range []string{"description", "coordinates", "category", "created_at"} {
		if _, ok := res[field]; !ok {
			t.Errorf("expected canonical geofence field %q", field)
		}
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in response")
	}
}

func TestGeofenceHandlerCreateValidationError(t *testing.T) {
	mockSvc := &mockGeofenceService{
		createFunc: func(ctx context.Context, input service.CreateGeofenceInput) (*service.CreateGeofenceOutput, error) {
			return nil, apperror.NewValidationError("polygon must be closed: first and last coordinates must be identical")
		},
	}

	h := handler.NewGeofenceHandler(mockSvc)

	body := service.CreateGeofenceInput{
		Name: "Invalid Zone",
		Coordinates: [][]float64{
			{37.7749, -122.4194},
			{37.7849, -122.4194},
			{37.7849, -122.4094},
		},
		Category: "delivery_zone",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/geofences", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.Create(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected status 400 Bad Request, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if _, ok := res["error"]; !ok {
		t.Error("expected error field in response")
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in error response")
	}
}

func TestGeofenceHandlerCreateDatabaseError(t *testing.T) {
	mockSvc := &mockGeofenceService{
		createFunc: func(ctx context.Context, input service.CreateGeofenceInput) (*service.CreateGeofenceOutput, error) {
			return nil, errors.New("connection to PostgreSQL pool refused")
		},
	}

	h := handler.NewGeofenceHandler(mockSvc)

	body := service.CreateGeofenceInput{
		Name: "Valid Zone",
		Coordinates: [][]float64{
			{37.7749, -122.4194},
			{37.7849, -122.4194},
			{37.7849, -122.4094},
			{37.7749, -122.4094},
			{37.7749, -122.4194},
		},
		Category: "delivery_zone",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/geofences", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.Create(w, req)

	// Database errors must return HTTP 500, not HTTP 400
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected status 500 Internal Server Error for DB failure, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if _, ok := res["error"]; !ok {
		t.Error("expected error field in 500 response")
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in 500 response")
	}
}

func TestGeofenceHandlerListAndFilter(t *testing.T) {
	mockSvc := &mockGeofenceService{
		listFunc: func(ctx context.Context, categoryFilter string) ([]model.Geofence, error) {
			list := []model.Geofence{
				{
					ID:          "geo_123",
					Name:        "Zone 1",
					Category:    "delivery_zone",
					Coordinates: [][]float64{{37.7749, -122.4194}, {37.7849, -122.4194}, {37.7849, -122.4094}, {37.7749, -122.4194}},
					CreatedAt:   time.Now().UTC(),
				},
			}
			if categoryFilter != "" && categoryFilter != "delivery_zone" {
				return []model.Geofence{}, nil
			}
			return list, nil
		},
	}

	h := handler.NewGeofenceHandler(mockSvc)

	// Test list without filter
	req := httptest.NewRequest(http.MethodGet, "/geofences", nil)
	w := httptest.NewRecorder()
	h.List(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	geofences, ok := res["geofences"].([]any)
	if !ok || len(geofences) != 1 {
		t.Fatalf("expected 1 geofence in list, got %v", geofences)
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in list response")
	}

	// Test list with non-matching category filter
	reqFiltered := httptest.NewRequest(http.MethodGet, "/geofences?category=restricted_zone", nil)
	wFiltered := httptest.NewRecorder()
	h.List(wFiltered, reqFiltered)

	var resFiltered map[string]any
	_ = json.Unmarshal(wFiltered.Body.Bytes(), &resFiltered)
	filteredList := resFiltered["geofences"].([]any)
	if len(filteredList) != 0 {
		t.Fatalf("expected 0 geofences for non-matching filter, got %d", len(filteredList))
	}
}
