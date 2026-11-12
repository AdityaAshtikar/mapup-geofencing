package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"mapup-geofencing/internal/config"
	"mapup-geofencing/internal/db"
	"mapup-geofencing/internal/handler"
	"mapup-geofencing/internal/repository"
	"mapup-geofencing/internal/service"
)

func main() {
	log.Println("Starting MapUp Geofencing & Vehicle Tracking System...")

	// 1. Load configuration
	cfg := config.Load()
	if err := cfg.Validate(); err != nil {
		log.Fatalf("Fatal: Invalid configuration: %v", err)
	}

	// 2. Connect to database
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	pool, err := db.NewPool(ctx, cfg)
	if err != nil {
		log.Fatalf("Fatal: Database initialization failed: %v", err)
	}
	defer pool.Close()
	log.Println("Connected to PostgreSQL successfully.")

	// 3. Run database migrations
	if err := db.RunMigrations(context.Background(), pool); err != nil {
		log.Fatalf("Fatal: Database migration failed: %v", err)
	}
	log.Println("Database migrations applied successfully.")

	// 4. Initialize Repositories and Services
	geofenceRepo := repository.NewGeofenceRepository(pool)
	vehicleRepo := repository.NewVehicleRepository(pool)
	locationRepo := repository.NewLocationRepository(pool)
	alertRepo := repository.NewAlertRepository(pool)
	violationRepo := repository.NewViolationRepository(pool)
	alertHub := service.NewAlertHub(cfg.AllowedOrigins)
	defer alertHub.Close()
	alertManager := service.NewAlertService(alertRepo, violationRepo, alertHub)
	defer alertManager.Close()

	geofenceService := service.NewGeofenceService(geofenceRepo)
	vehicleService := service.NewVehicleService(vehicleRepo)
	locationService := service.NewLocationService(locationRepo, alertManager)

	// Handlers
	geofenceHandler := handler.NewGeofenceHandler(geofenceService)
	vehicleHandler := handler.NewVehicleHandler(vehicleService)
	locationHandler := handler.NewLocationHandler(locationService)
	alertHandler := handler.NewAlertHandler(alertManager)
	healthHandler := handler.NewHealthHandler(pool)

	// 5. Setup Router
	r := chi.NewRouter()

	// Standard middlewares
	r.Use(chimiddleware.RequestID)
	r.Use(chimiddleware.RealIP)
	r.Use(chimiddleware.Logger)
	r.Use(chimiddleware.Recoverer)

	// CORS configuration
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   cfg.AllowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-CSRF-Token"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	// Health check endpoint (Development & operational check)
	r.Get("/health", healthHandler.Check)

	// Geofence Endpoints (Milestone 2)
	r.Post("/geofences", geofenceHandler.Create)
	r.Get("/geofences", geofenceHandler.List)

	// Vehicle Endpoints (Milestone 2)
	r.Post("/vehicles", vehicleHandler.Create)
	r.Get("/vehicles", vehicleHandler.List)

	// Vehicle Location Tracking Endpoints (Milestone 3)
	r.Post("/vehicles/location", locationHandler.UpdateLocation)
	r.Get("/vehicles/location/{vehicle_id}", locationHandler.GetLocation)

	// Alert configuration, durable event history, and real-time notifications (Milestone 4)
	r.Post("/alerts/configure", alertHandler.Configure)
	r.Get("/alerts", alertHandler.List)
	r.Get("/violations/history", alertHandler.History)
	r.Handle("/ws/alerts", alertHub)

	// 6. Start HTTP Server with Graceful Shutdown
	server := &http.Server{
		Addr:         ":" + cfg.Port,
		Handler:      r,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	serverErrors := make(chan error, 1)
	go func() {
		log.Printf("Server listening on port %s (env: %s)", cfg.Port, cfg.Env)
		serverErrors <- server.ListenAndServe()
	}()

	// Listen for OS interrupt signals
	shutdown := make(chan os.Signal, 1)
	signal.Notify(shutdown, os.Interrupt, syscall.SIGTERM)

	select {
	case err := <-serverErrors:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("Server error: %v", err)
		}
	case sig := <-shutdown:
		log.Printf("Shutdown signal received (%v), gracefully shutting down...", sig)

		shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer shutdownCancel()

		if err := server.Shutdown(shutdownCtx); err != nil {
			log.Printf("Graceful shutdown failed, forcing stop: %v", err)
			_ = server.Close()
		}
	}

	log.Println("Server stopped cleanly.")
}
