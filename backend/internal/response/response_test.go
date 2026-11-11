package response_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"mapup-geofencing/internal/response"
)

func TestJSONResponseContainsTimeNs(t *testing.T) {
	w := httptest.NewRecorder()
	start := time.Now()

	data := map[string]any{
		"message": "hello world",
	}

	response.JSON(w, http.StatusOK, data, start)

	if w.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode json: %v", err)
	}

	timeNsVal, exists := res["time_ns"]
	if !exists {
		t.Fatal("expected time_ns field in response")
	}

	timeNsStr, ok := timeNsVal.(string)
	if !ok {
		t.Fatalf("expected time_ns to be string, got %T", timeNsVal)
	}

	ns, err := strconv.ParseInt(timeNsStr, 10, 64)
	if err != nil {
		t.Fatalf("time_ns string could not be parsed to integer: %v", err)
	}

	if ns < 0 {
		t.Fatalf("time_ns cannot be negative, got %d", ns)
	}
}

func TestErrorResponseContainsTimeNs(t *testing.T) {
	w := httptest.NewRecorder()
	start := time.Now()

	response.Error(w, http.StatusBadRequest, "invalid request payload", start)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected status 400, got %d", w.Code)
	}

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode json: %v", err)
	}

	if res["error"] != "invalid request payload" {
		t.Fatalf("expected error message 'invalid request payload', got '%v'", res["error"])
	}

	if _, exists := res["time_ns"]; !exists {
		t.Fatal("expected time_ns field in error response")
	}
}
