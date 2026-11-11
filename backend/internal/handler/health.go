package handler

import (
	"context"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"mapup-geofencing/internal/response"
)

// HealthHandler provides health check endpoints for development and operations
type HealthHandler struct {
	pool *pgxpool.Pool
}

// NewHealthHandler creates a new HealthHandler
func NewHealthHandler(pool *pgxpool.Pool) *HealthHandler {
	return &HealthHandler{pool: pool}
}

// Check returns the system health including database ping status
func (h *HealthHandler) Check(w http.ResponseWriter, r *http.Request) {
	start := time.Now()

	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()

	dbStatus := "connected"
	if err := h.pool.Ping(ctx); err != nil {
		dbStatus = "unreachable: " + err.Error()
		response.Error(w, http.StatusServiceUnavailable, "database is unreachable", start)
		return
	}

	response.JSON(w, http.StatusOK, map[string]any{
		"status":    "ok",
		"database":  dbStatus,
		"timestamp": time.Now().UTC().Format(time.RFC3339),
	}, start)
}
