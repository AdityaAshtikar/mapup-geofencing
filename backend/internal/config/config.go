package config

import (
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config holds all configuration loaded from environment variables
type Config struct {
	Port              string
	Env               string
	DatabaseURL       string
	DBMaxConns        int32
	DBMinConns        int32
	DBMaxConnLifetime time.Duration
	DBMaxConnIdleTime time.Duration
	AllowedOrigins    []string
}

// Load loads configuration from environment variables with sensible defaults
func Load() *Config {
	env := getEnv("ENV", "development")
	databaseDefault := "postgres://postgres:postgres@localhost:5432/geofencing?sslmode=disable"
	originDefaults := []string{"http://localhost:5173", "http://localhost:3000"}
	if strings.EqualFold(env, "production") {
		// Production must be configured explicitly; never silently use local credentials.
		databaseDefault = ""
		originDefaults = nil
	}

	return &Config{
		Port:              getEnv("PORT", "8080"),
		Env:               env,
		DatabaseURL:       getEnv("DATABASE_URL", databaseDefault),
		DBMaxConns:        getEnvAsInt32("DB_MAX_CONNS", 25),
		DBMinConns:        getEnvAsInt32("DB_MIN_CONNS", 5),
		DBMaxConnLifetime: getEnvAsDuration("DB_MAX_CONN_LIFETIME", 1*time.Hour),
		DBMaxConnIdleTime: getEnvAsDuration("DB_MAX_CONN_IDLE_TIME", 30*time.Minute),
		AllowedOrigins:    getEnvAsSlice("ALLOWED_ORIGINS", originDefaults),
	}
}

// Validate checks settings that must be explicit for a production deployment.
func (c *Config) Validate() error {
	if !strings.EqualFold(c.Env, "production") {
		return nil
	}
	if strings.TrimSpace(c.DatabaseURL) == "" {
		return fmt.Errorf("DATABASE_URL must be set when ENV=production")
	}
	databaseURL, err := url.Parse(c.DatabaseURL)
	if err != nil || (databaseURL.Scheme != "postgres" && databaseURL.Scheme != "postgresql") || databaseURL.Hostname() == "" {
		return fmt.Errorf("DATABASE_URL must be a valid postgres or postgresql URL")
	}
	if len(c.AllowedOrigins) == 0 {
		return fmt.Errorf("ALLOWED_ORIGINS must include the deployed frontend origin when ENV=production")
	}
	for _, origin := range c.AllowedOrigins {
		parsed, err := url.Parse(origin)
		if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.User != nil {
			return fmt.Errorf("production ALLOWED_ORIGINS must contain HTTPS origins only; invalid origin %q", origin)
		}
	}
	return nil
}

func getEnv(key, defaultVal string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return defaultVal
}

func getEnvAsInt32(key string, defaultVal int32) int32 {
	if val := os.Getenv(key); val != "" {
		if i, err := strconv.ParseInt(val, 10, 32); err == nil {
			return int32(i)
		}
	}
	return defaultVal
}

func getEnvAsDuration(key string, defaultVal time.Duration) time.Duration {
	if val := os.Getenv(key); val != "" {
		if d, err := time.ParseDuration(val); err == nil {
			return d
		}
	}
	return defaultVal
}

func getEnvAsSlice(key string, defaultVal []string) []string {
	if val := os.Getenv(key); val != "" {
		parts := strings.Split(val, ",")
		var res []string
		for _, p := range parts {
			trimmed := strings.TrimSpace(p)
			if trimmed != "" {
				res = append(res, trimmed)
			}
		}
		if len(res) > 0 {
			return res
		}
	}
	return defaultVal
}
