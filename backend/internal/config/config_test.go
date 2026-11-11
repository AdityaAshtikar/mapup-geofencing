package config_test

import (
	"os"
	"testing"
	"time"

	"mapup-geofencing/internal/config"
)

func TestConfigDefaults(t *testing.T) {
	// Clear any overrides for test
	os.Unsetenv("PORT")
	os.Unsetenv("ENV")
	os.Unsetenv("DATABASE_URL")

	cfg := config.Load()

	if cfg.Port != "8080" {
		t.Errorf("expected default Port 8080, got %s", cfg.Port)
	}
	if cfg.Env != "development" {
		t.Errorf("expected default Env development, got %s", cfg.Env)
	}
	if cfg.DBMaxConns != 25 {
		t.Errorf("expected default DBMaxConns 25, got %d", cfg.DBMaxConns)
	}
	if cfg.DBMinConns != 5 {
		t.Errorf("expected default DBMinConns 5, got %d", cfg.DBMinConns)
	}
	if cfg.DBMaxConnLifetime != 1*time.Hour {
		t.Errorf("expected default DBMaxConnLifetime 1h, got %v", cfg.DBMaxConnLifetime)
	}
}

func TestConfigEnvOverrides(t *testing.T) {
	t.Setenv("PORT", "9090")
	t.Setenv("ENV", "production")
	t.Setenv("DB_MAX_CONNS", "50")

	cfg := config.Load()

	if cfg.Port != "9090" {
		t.Errorf("expected overridden Port 9090, got %s", cfg.Port)
	}
	if cfg.Env != "production" {
		t.Errorf("expected overridden Env production, got %s", cfg.Env)
	}
	if cfg.DBMaxConns != 50 {
		t.Errorf("expected overridden DBMaxConns 50, got %d", cfg.DBMaxConns)
	}
}
