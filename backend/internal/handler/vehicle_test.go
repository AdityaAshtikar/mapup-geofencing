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

type mockVehicleService struct {
	registerFunc func(ctx context.Context, input service.RegisterVehicleInput) (*service.RegisterVehicleOutput, error)
	listFunc     func(ctx context.Context) ([]model.Vehicle, error)
}

func (m *mockVehicleService) Register(ctx context.Context, input service.RegisterVehicleInput) (*service.RegisterVehicleOutput, error) {
	if m.registerFunc != nil {
		return m.registerFunc(ctx, input)
	}
	return nil, nil
}

func (m *mockVehicleService) List(ctx context.Context) ([]model.Vehicle, error) {
	if m.listFunc != nil {
		return m.listFunc(ctx)
	}
	return nil, nil
}

func TestVehicleHandlerRegisterSuccess(t *testing.T) {
	mockSvc := &mockVehicleService{
		registerFunc: func(ctx context.Context, input service.RegisterVehicleInput) (*service.RegisterVehicleOutput, error) {
			return &service.RegisterVehicleOutput{
				ID:            "veh_456",
				VehicleNumber: input.VehicleNumber,
				DriverName:    input.DriverName,
				VehicleType:   input.VehicleType,
				Phone:         input.Phone,
				Status:        "active",
				CreatedAt:     time.Date(2025, 1, 15, 9, 0, 0, 0, time.UTC),
			}, nil
		},
	}

	h := handler.NewVehicleHandler(mockSvc)

	body := service.RegisterVehicleInput{
		VehicleNumber: "KA-01-AB-1234",
		DriverName:    "John Doe",
		VehicleType:   "truck",
		Phone:         "+1234567890",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/vehicles", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.Create(w, req)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected status 201, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if res["id"] != "veh_456" {
		t.Errorf("expected id veh_456, got %v", res["id"])
	}
	if res["vehicle_number"] != "KA-01-AB-1234" {
		t.Errorf("expected vehicle_number KA-01-AB-1234, got %v", res["vehicle_number"])
	}
	if res["status"] != "active" {
		t.Errorf("expected status active, got %v", res["status"])
	}
	for _, field := range []string{"driver_name", "vehicle_type", "phone", "created_at"} {
		if _, ok := res[field]; !ok {
			t.Errorf("expected canonical registration field %q", field)
		}
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in response")
	}
}

func TestVehicleHandlerRegisterDuplicate(t *testing.T) {
	mockSvc := &mockVehicleService{
		registerFunc: func(ctx context.Context, input service.RegisterVehicleInput) (*service.RegisterVehicleOutput, error) {
			return nil, apperror.ErrDuplicateVehicle
		},
	}

	h := handler.NewVehicleHandler(mockSvc)

	body := service.RegisterVehicleInput{
		VehicleNumber: "KA-01-AB-1234",
		DriverName:    "John Doe",
		VehicleType:   "truck",
		Phone:         "+1234567890",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/vehicles", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.Create(w, req)

	if w.Code != http.StatusConflict {
		t.Fatalf("expected status 409 Conflict, got %d", w.Code)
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

func TestVehicleHandlerRegisterValidationError(t *testing.T) {
	mockSvc := &mockVehicleService{
		registerFunc: func(ctx context.Context, input service.RegisterVehicleInput) (*service.RegisterVehicleOutput, error) {
			return nil, apperror.NewValidationError("vehicle_number is required and cannot be empty")
		},
	}

	h := handler.NewVehicleHandler(mockSvc)

	body := service.RegisterVehicleInput{
		VehicleNumber: "",
		DriverName:    "John Doe",
		VehicleType:   "truck",
		Phone:         "+1234567890",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/vehicles", bytes.NewReader(bodyBytes))
	w := httptest.NewRecorder()

	h.Create(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected status 400 Bad Request, got %d", w.Code)
	}

	var res map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in error response")
	}
}

func TestVehicleHandlerRegisterDatabaseError(t *testing.T) {
	mockSvc := &mockVehicleService{
		registerFunc: func(ctx context.Context, input service.RegisterVehicleInput) (*service.RegisterVehicleOutput, error) {
			return nil, errors.New("database connection failed")
		},
	}

	h := handler.NewVehicleHandler(mockSvc)

	body := service.RegisterVehicleInput{
		VehicleNumber: "KA-01-AB-1234",
		DriverName:    "John Doe",
		VehicleType:   "truck",
		Phone:         "+1234567890",
	}

	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/vehicles", bytes.NewReader(bodyBytes))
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

func TestVehicleHandlerList(t *testing.T) {
	mockSvc := &mockVehicleService{
		listFunc: func(ctx context.Context) ([]model.Vehicle, error) {
			return []model.Vehicle{
				{
					ID:            "veh_456",
					VehicleNumber: "KA-01-AB-1234",
					DriverName:    "John Doe",
					VehicleType:   "truck",
					Phone:         "+1234567890",
					Status:        "active",
					CreatedAt:     time.Now().UTC(),
				},
			}, nil
		},
	}

	h := handler.NewVehicleHandler(mockSvc)

	req := httptest.NewRequest(http.MethodGet, "/vehicles", nil)
	w := httptest.NewRecorder()
	h.List(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	vehicles, ok := res["vehicles"].([]any)
	if !ok || len(vehicles) != 1 {
		t.Fatalf("expected 1 vehicle in response, got %v", vehicles)
	}
	if _, ok := res["time_ns"]; !ok {
		t.Error("expected time_ns in response")
	}
}
