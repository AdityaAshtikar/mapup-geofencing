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

	"github.com/go-chi/chi/v5"
	"mapup-geofencing/internal/apperror"
	"mapup-geofencing/internal/handler"
	"mapup-geofencing/internal/model"
	"mapup-geofencing/internal/service"
)

type alertServiceFake struct {
	configure func(service.ConfigureAlertInput) (*service.ConfigureAlertOutput, error)
	list      func(string, string) ([]model.AlertRule, error)
	history   func(service.ViolationHistoryInput) (*service.ViolationHistoryOutput, error)
}

func (f *alertServiceFake) Configure(_ context.Context, input service.ConfigureAlertInput) (*service.ConfigureAlertOutput, error) {
	return f.configure(input)
}
func (f *alertServiceFake) List(_ context.Context, geofenceID, vehicleID string) ([]model.AlertRule, error) {
	return f.list(geofenceID, vehicleID)
}
func (f *alertServiceFake) History(_ context.Context, input service.ViolationHistoryInput) (*service.ViolationHistoryOutput, error) {
	return f.history(input)
}

func hasTimeNS(t *testing.T, body []byte) {
	t.Helper()
	var payload map[string]any
	if err := json.Unmarshal(body, &payload); err != nil {
		t.Fatalf("invalid JSON response: %v", err)
	}
	if _, ok := payload["time_ns"]; !ok {
		t.Fatalf("response is missing time_ns: %s", body)
	}
}

func TestAlertConfigureStatusAndTimeNS(t *testing.T) {
	fake := &alertServiceFake{
		configure: func(input service.ConfigureAlertInput) (*service.ConfigureAlertOutput, error) {
			if input.GeofenceID != "geo_1" || input.VehicleID != nil || input.EventType != "entry" {
				t.Fatalf("unexpected configure input: %+v", input)
			}
			vehicleNumber := "TRUCK-A"
			return &service.ConfigureAlertOutput{
				AlertID: "alert_1", GeofenceID: "geo_1", GeofenceName: "Depot",
				VehicleID: nil, VehicleNumber: &vehicleNumber, EventType: "entry", Status: "active",
				CreatedAt: time.Date(2025, 1, 15, 9, 15, 0, 0, time.UTC),
			}, nil
		},
	}
	h := handler.NewAlertHandler(fake)
	request := httptest.NewRequest(http.MethodPost, "/alerts/configure", bytes.NewBufferString(`{"geofence_id":"geo_1","event_type":"entry"}`))
	response := httptest.NewRecorder()
	h.Configure(response, request)
	if response.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d", response.Code)
	}
	hasTimeNS(t, response.Body.Bytes())
	var payload map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"geofence_name", "vehicle_number", "created_at"} {
		if _, ok := payload[field]; !ok {
			t.Errorf("expected canonical alert field %q", field)
		}
	}
}

func TestAlertConfigureErrorStatusesHaveTimeNS(t *testing.T) {
	for _, testCase := range []struct {
		name string
		err  error
		want int
	}{
		{name: "validation", err: apperror.NewValidationError("bad rule"), want: http.StatusBadRequest},
		{name: "missing reference", err: apperror.ErrNotFound, want: http.StatusNotFound},
		{name: "duplicate", err: apperror.ErrDuplicateAlertRule, want: http.StatusConflict},
		{name: "database", err: errors.New("database error"), want: http.StatusInternalServerError},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			fake := &alertServiceFake{configure: func(service.ConfigureAlertInput) (*service.ConfigureAlertOutput, error) {
				return nil, testCase.err
			}}
			h := handler.NewAlertHandler(fake)
			request := httptest.NewRequest(http.MethodPost, "/alerts/configure", bytes.NewBufferString(`{"geofence_id":"geo_1","event_type":"entry"}`))
			response := httptest.NewRecorder()
			h.Configure(response, request)
			if response.Code != testCase.want {
				t.Fatalf("expected %d, got %d", testCase.want, response.Code)
			}
			hasTimeNS(t, response.Body.Bytes())
		})
	}
}

func TestAlertListFiltersAndTimeNS(t *testing.T) {
	fake := &alertServiceFake{list: func(geofenceID, vehicleID string) ([]model.AlertRule, error) {
		if geofenceID != "geo_1" || vehicleID != "veh_1" {
			t.Fatalf("unexpected filters: %q %q", geofenceID, vehicleID)
		}
		return []model.AlertRule{{ID: "alert_1", GeofenceID: "geo_1", VehicleID: nil, EventType: "entry", Status: "active"}}, nil
	}}
	h := handler.NewAlertHandler(fake)
	router := chi.NewRouter()
	router.Get("/alerts", h.List)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/alerts?geofence_id=geo_1&vehicle_id=veh_1", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	hasTimeNS(t, response.Body.Bytes())
	var payload map[string]any
	_ = json.Unmarshal(response.Body.Bytes(), &payload)
	rules := payload["alerts"].([]any)
	if rules[0].(map[string]any)["vehicle_id"] != nil {
		t.Fatalf("all-vehicle rule must have null vehicle_id: %v", rules[0])
	}
}

func TestViolationHistoryLimitValidationAndTimeNS(t *testing.T) {
	for _, limit := range []string{"bad", "0", "-1"} {
		t.Run(limit, func(t *testing.T) {
			fake := &alertServiceFake{}
			h := handler.NewAlertHandler(fake)
			router := chi.NewRouter()
			router.Get("/violations/history", h.History)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/violations/history?vehicle_id=veh_1&limit="+limit, nil))
			if response.Code != http.StatusBadRequest {
				t.Fatalf("expected 400, got %d", response.Code)
			}
			hasTimeNS(t, response.Body.Bytes())
		})
	}
}

func TestViolationHistorySuccessAndTimeNS(t *testing.T) {
	fake := &alertServiceFake{history: func(input service.ViolationHistoryInput) (*service.ViolationHistoryOutput, error) {
		if input.VehicleID != "veh_1" || input.GeofenceID != "geo_1" || input.StartDate == "" || input.EndDate == "" {
			t.Fatalf("unexpected history filters: %+v", input)
		}
		return &service.ViolationHistoryOutput{Violations: []model.Violation{}, TotalCount: 0}, nil
	}}
	h := handler.NewAlertHandler(fake)
	router := chi.NewRouter()
	router.Get("/violations/history", h.History)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet,
		"/violations/history?vehicle_id=veh_1&geofence_id=geo_1&start_date=2025-01-01T00:00:00Z&end_date=2025-01-02T00:00:00Z", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", response.Code)
	}
	hasTimeNS(t, response.Body.Bytes())
}
