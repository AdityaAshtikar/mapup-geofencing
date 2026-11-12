package handler_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/handler"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/service"
)

type mockLocationService struct {
	updateFunc func(ctx context.Context, input service.UpdateLocationInput) (*service.UpdateLocationOutput, error)
	getFunc    func(ctx context.Context, vehicleID string) (*service.GetVehicleLocationOutput, error)
}

func (m *mockLocationService) UpdateLocation(ctx context.Context, input service.UpdateLocationInput) (*service.UpdateLocationOutput, error) {
	if m.updateFunc != nil {
		return m.updateFunc(ctx, input)
	}
	return nil, nil
}

func (m *mockLocationService) GetVehicleLocation(ctx context.Context, vehicleID string) (*service.GetVehicleLocationOutput, error) {
	if m.getFunc != nil {
		return m.getFunc(ctx, vehicleID)
	}
	return nil, nil
}

func TestLocationHandlerUpdateSuccess(t *testing.T) {
	mockSvc := &mockLocationService{
		updateFunc: func(ctx context.Context, input service.UpdateLocationInput) (*service.UpdateLocationOutput, error) {
			return &service.UpdateLocationOutput{
				VehicleID:       input.VehicleID,
				LocationUpdated: true,
				CurrentLocation: &service.CurrentLocationInfo{
					Latitude:  input.Latitude,
					Longitude: input.Longitude,
					Timestamp: input.Timestamp,
				},
				CurrentGeofences: []model.CurrentGeofenceStatus{
					{
						GeofenceID:   "geo_123",
						GeofenceName: "Downtown Delivery Zone",
						Status:       "inside",
					},
				},
			}, nil
		},
	}

	h := handler.NewLocationHandler(mockSvc)

	body := service.UpdateLocationInput{
		VehicleID: "veh_456",
		Latitude:  37.7849,
		Longitude: -122.4194,
		Timestamp: "2025-01-15T10:35:00Z",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/vehicles/location", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.UpdateLocation(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if res["vehicle_id"] != "veh_456" {
		t.Errorf("expected vehicle_id veh_456, got %v", res["vehicle_id"])
	}
	if res["location_updated"] != true {
		t.Errorf("expected location_updated true, got %v", res["location_updated"])
	}
	location, ok := res["current_location"].(map[string]any)
	if !ok || location["latitude"] != body.Latitude || location["longitude"] != body.Longitude || location["timestamp"] != body.Timestamp {
		t.Errorf("expected canonical current_location fields in response, got %v", res["current_location"])
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in response")
	}
}

func TestLocationHandlerUpdateUnknownVehicle(t *testing.T) {
	mockSvc := &mockLocationService{
		updateFunc: func(ctx context.Context, input service.UpdateLocationInput) (*service.UpdateLocationOutput, error) {
			return nil, apperror.ErrNotFound
		},
	}

	h := handler.NewLocationHandler(mockSvc)

	body := service.UpdateLocationInput{
		VehicleID: "veh_nonexistent",
		Latitude:  37.7849,
		Longitude: -122.4194,
		Timestamp: "2025-01-15T10:35:00Z",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/vehicles/location", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.UpdateLocation(w, req)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected status 404, got %d", w.Code)
	}

	var res map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if res["error"] != "vehicle not found" {
		t.Errorf("expected 'vehicle not found', got %v", res["error"])
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in error response")
	}
}

func TestLocationHandlerUpdateValidationError(t *testing.T) {
	mockSvc := &mockLocationService{
		updateFunc: func(ctx context.Context, input service.UpdateLocationInput) (*service.UpdateLocationOutput, error) {
			return nil, apperror.NewValidationError("latitude must be between -90 and 90")
		},
	}

	h := handler.NewLocationHandler(mockSvc)

	body := service.UpdateLocationInput{
		VehicleID: "veh_456",
		Latitude:  95.0,
		Longitude: -122.4194,
		Timestamp: "2025-01-15T10:35:00Z",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/vehicles/location", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.UpdateLocation(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected status 400, got %d", w.Code)
	}

	var res map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in error response")
	}
}

func TestLocationHandlerFutureTimestampValidationResponse(t *testing.T) {
	mockSvc := &mockLocationService{
		updateFunc: func(ctx context.Context, input service.UpdateLocationInput) (*service.UpdateLocationOutput, error) {
			return nil, apperror.NewValidationError("timestamp cannot be in the future")
		},
	}

	h := handler.NewLocationHandler(mockSvc)
	body := service.UpdateLocationInput{
		VehicleID: "veh_456",
		Latitude:  37.7849,
		Longitude: -122.4194,
		Timestamp: "2099-01-15T10:35:00Z",
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/vehicles/location", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.UpdateLocation(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected status 400, got %d", w.Code)
	}
	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	if res["error"] != "timestamp cannot be in the future" {
		t.Errorf("expected clear future timestamp error, got %v", res["error"])
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in validation error response")
	}
}

func TestLocationHandlerGetSuccess(t *testing.T) {
	mockSvc := &mockLocationService{
		getFunc: func(ctx context.Context, vehicleID string) (*service.GetVehicleLocationOutput, error) {
			return &service.GetVehicleLocationOutput{
				VehicleID:     vehicleID,
				VehicleNumber: "KA-01-AB-1234",
				CurrentLocation: &service.CurrentLocationInfo{
					Latitude:  37.7849,
					Longitude: -122.4194,
					Timestamp: "2025-01-15T10:35:00Z",
				},
				CurrentGeofences: []model.CurrentGeofenceStatus{
					{
						GeofenceID:   "geo_123",
						GeofenceName: "Downtown Delivery Zone",
						Category:     "delivery_zone",
					},
				},
			}, nil
		},
	}

	h := handler.NewLocationHandler(mockSvc)

	r := chi.NewRouter()
	r.Get("/vehicles/location/{vehicle_id}", h.GetLocation)

	req := httptest.NewRequest(http.MethodGet, "/vehicles/location/veh_456", nil)
	w := httptest.NewRecorder()

	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if res["vehicle_id"] != "veh_456" {
		t.Errorf("expected vehicle_id veh_456, got %v", res["vehicle_id"])
	}
	if res["vehicle_number"] != "KA-01-AB-1234" {
		t.Errorf("expected vehicle_number KA-01-AB-1234, got %v", res["vehicle_number"])
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in response")
	}
}

func TestLocationHandlerGetNotFound(t *testing.T) {
	mockSvc := &mockLocationService{
		getFunc: func(ctx context.Context, vehicleID string) (*service.GetVehicleLocationOutput, error) {
			return nil, apperror.ErrNotFound
		},
	}

	h := handler.NewLocationHandler(mockSvc)

	r := chi.NewRouter()
	r.Get("/vehicles/location/{vehicle_id}", h.GetLocation)

	req := httptest.NewRequest(http.MethodGet, "/vehicles/location/veh_unknown", nil)
	w := httptest.NewRecorder()

	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected status 404, got %d", w.Code)
	}

	var res map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if res["error"] != "vehicle not found" {
		t.Errorf("expected error 'vehicle not found', got %v", res["error"])
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in error response")
	}
}

func TestLocationHandlerGetInternalError(t *testing.T) {
	mockSvc := &mockLocationService{
		getFunc: func(ctx context.Context, vehicleID string) (*service.GetVehicleLocationOutput, error) {
			return nil, errors.New("db connection lost")
		},
	}

	h := handler.NewLocationHandler(mockSvc)

	r := chi.NewRouter()
	r.Get("/vehicles/location/{vehicle_id}", h.GetLocation)

	req := httptest.NewRequest(http.MethodGet, "/vehicles/location/veh_456", nil)
	w := httptest.NewRecorder()

	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected status 500, got %d", w.Code)
	}
}
