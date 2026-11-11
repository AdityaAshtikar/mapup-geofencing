-- Enable PostGIS extension
CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Geofences
CREATE TABLE IF NOT EXISTS geofences (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    boundary    GEOMETRY(Polygon, 4326) NOT NULL,
    category    TEXT NOT NULL CHECK (category IN ('delivery_zone', 'restricted_zone', 'toll_zone', 'customer_area')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_geofences_valid_polygon CHECK (ST_IsValid(boundary) AND GeometryType(boundary) = 'POLYGON')
);

CREATE INDEX IF NOT EXISTS idx_geofences_boundary ON geofences USING GIST (boundary);
CREATE INDEX IF NOT EXISTS idx_geofences_category ON geofences (category);

-- 2. Vehicles
CREATE TABLE IF NOT EXISTS vehicles (
    id              TEXT PRIMARY KEY,
    vehicle_number  TEXT UNIQUE NOT NULL,
    driver_name     TEXT NOT NULL,
    vehicle_type    TEXT NOT NULL,
    phone           TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Vehicle Locations (Historical audit log)
CREATE TABLE IF NOT EXISTS vehicle_locations (
    id          BIGSERIAL PRIMARY KEY,
    vehicle_id  TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    point       GEOMETRY(Point, 4326) NOT NULL,
    latitude    DOUBLE PRECISION NOT NULL,
    longitude   DOUBLE PRECISION NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vl_vehicle_time ON vehicle_locations (vehicle_id, recorded_at DESC);

-- 4. Vehicle Geofence State (Active containment tracking)
-- Preserves entered_at timestamp while vehicle remains inside
CREATE TABLE IF NOT EXISTS vehicle_geofence_state (
    vehicle_id  TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    geofence_id TEXT NOT NULL REFERENCES geofences(id) ON DELETE CASCADE,
    entered_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (vehicle_id, geofence_id)
);

-- 5. Alert Rules (Configured rules per geofence and optional vehicle)
-- PostgreSQL 15+ UNIQUE NULLS NOT DISTINCT treats NULL = NULL for deduplicating rules applying to all vehicles
CREATE TABLE IF NOT EXISTS alert_rules (
    id           TEXT PRIMARY KEY,
    geofence_id  TEXT NOT NULL REFERENCES geofences(id) ON DELETE CASCADE,
    vehicle_id   TEXT REFERENCES vehicles(id) ON DELETE CASCADE,
    event_type   TEXT NOT NULL CHECK (event_type IN ('entry', 'exit', 'both')),
    status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_alert_rule UNIQUE NULLS NOT DISTINCT (geofence_id, vehicle_id, event_type)
);

CREATE INDEX IF NOT EXISTS idx_ar_match ON alert_rules (geofence_id, event_type, vehicle_id);

-- 6. Violations (Persisted event history for entry/exit events)
CREATE TABLE IF NOT EXISTS violations (
    id          TEXT PRIMARY KEY,
    vehicle_id  TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    geofence_id TEXT NOT NULL REFERENCES geofences(id) ON DELETE CASCADE,
    event_type  TEXT NOT NULL CHECK (event_type IN ('entry', 'exit')),
    latitude    DOUBLE PRECISION NOT NULL,
    longitude   DOUBLE PRECISION NOT NULL,
    timestamp   TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_violations_vehicle_time ON violations (vehicle_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_violations_geofence_time ON violations (geofence_id, timestamp DESC);
