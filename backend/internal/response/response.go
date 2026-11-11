package response

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"
)

// JSON sends a JSON response with the HTTP status code and adds execution time in nanoseconds (time_ns)
// as required by the assignment specification.
func JSON(w http.ResponseWriter, status int, data any, start time.Time) {
	elapsedNs := strconv.FormatInt(time.Since(start).Nanoseconds(), 10)

	var payload map[string]any

	switch v := data.(type) {
	case map[string]any:
		payload = v
	default:
		// Convert struct or other types to map so time_ns can be appended at top-level
		raw, err := json.Marshal(data)
		if err != nil {
			http.Error(w, `{"error":"failed to serialize response","time_ns":"`+elapsedNs+`"}`, http.StatusInternalServerError)
			return
		}
		if err := json.Unmarshal(raw, &payload); err != nil {
			http.Error(w, `{"error":"failed to parse payload","time_ns":"`+elapsedNs+`"}`, http.StatusInternalServerError)
			return
		}
	}

	payload["time_ns"] = elapsedNs

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// Error writes a standardized JSON error message with time_ns
func Error(w http.ResponseWriter, status int, message string, start time.Time) {
	JSON(w, status, map[string]any{
		"error": message,
	}, start)
}
