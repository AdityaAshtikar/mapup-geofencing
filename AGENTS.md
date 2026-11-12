# MapUp Geofencing Assessment — Agent Instructions

## Project goal
Build the MapUp Full-Stack Developer Assessment: a Go REST API and real-time alert service backed by PostgreSQL/PostGIS, plus a React frontend. The assignment README in this repository is the source of truth for endpoint paths, HTTP methods, JSON field names, validation, response shapes, and submission requirements. Read it before implementing or changing a feature.

The candidate has about six years of experience, primarily in React/frontend development, and is newer to Go/PostGIS. Keep the implementation understandable and interview-explainable. When making non-trivial changes, briefly explain the reasoning and trade-offs in plain language.

## Non-negotiable rules
1. **Do not change the assignment contract.** Preserve all nine endpoint paths, methods, request fields, response fields, and WebSocket message format exactly as documented in `README.md`.
2. **Every HTTP response includes `time_ns`**, including validation, not-found, conflict, and internal-error responses. Timing must be measured inside each handler.
3. Follow the existing architecture unless there is a concrete reason to change it. Avoid broad rewrites, speculative abstractions, and unnecessary dependencies.
4. Inspect the existing implementation and `git status` before editing. Preserve working code and the user's uncommitted changes. Do not overwrite files wholesale when a targeted change is sufficient.
5. Do not commit, push, deploy, delete data, reset databases, or run destructive commands unless the user explicitly asks.
6. Never print, copy, or expose `.env` contents, credentials, tokens, or secrets. Keep `.env` out of Git and ZIPs. Use `.env.example` for documentation.
7. Do not claim tests passed if they were skipped. Report PASS, FAIL, and SKIP separately, and state whether PostGIS integration tests actually ran.
8. The candidate must understand and be able to explain all submitted code. Prefer small steps, clear names, and focused comments over clever code.

## Required technology and current stack
- Backend: Go 1.25, Chi router, pgx v5, Gorilla WebSocket, Nanoid.
- Database: PostgreSQL 16 with PostGIS, currently configured as `postgis/postgis:16-3.4`.
- Frontend: React (Vite + TypeScript is the planned approach), with a map library such as Leaflet.
- Local infrastructure: Docker Compose.
- Current repository layout:
  - `backend/cmd/server`: application entry point and route wiring.
  - `backend/internal/handler`: HTTP handlers.
  - `backend/internal/service`: business logic.
  - `backend/internal/repository`: PostgreSQL/PostGIS access.
  - `backend/internal/model`: domain/request/response models.
  - `backend/internal/validator`: input validation.
  - `backend/internal/geo`: coordinate and geometry conversion helpers.
  - `backend/internal/db`: connection pool and migrations.
  - `backend/internal/response`: JSON response helpers including `time_ns`.
  - `backend/internal/apperror`: application error types.
  - `backend/internal/db/migrations`: SQL migrations.
- Docker Compose is at repository root. The `db` service exposes PostgreSQL on localhost port 5432; the backend listens on 8080.

## Assignment API contract
Implement and preserve these exact endpoints (see README for exact JSON schemas and examples):
1. `POST /geofences`
2. `GET /geofences` — optional `category` filter
3. `POST /vehicles`
4. `GET /vehicles`
5. `POST /vehicles/location`
6. `GET /vehicles/location/{vehicle_id}`
7. `POST /alerts/configure`
8. `GET /alerts` — optional `geofence_id` and `vehicle_id` filters
9. `GET /violations/history` — optional `vehicle_id`, `geofence_id`, `start_date`, `end_date`, and `limit` (default 50, maximum 500)

WebSocket endpoint: `/ws/alerts`. It must support multiple concurrent clients and emit the documented message structure (`event_id`, `event_type`, `timestamp`, `vehicle`, `geofence`, `location`).

## Approved domain and database decisions
- Geofence categories are exactly: `delivery_zone`, `restricted_zone`, `toll_zone`, `customer_area`.
- Alert event types are exactly: `entry`, `exit`, `both`.
- A missing `vehicle_id` on an alert rule means the rule applies to all vehicles.
- API coordinates are `[latitude, longitude]`; PostGIS geometry construction and GeoJSON use `[longitude, latitude]`. Always convert explicitly.
- Geofences are closed polygons: first coordinate equals last; at least four coordinate pairs (three unique vertices plus closing point); validate latitude `[-90, 90]` and longitude `[-180, 180]`.
- Overlapping geofences are valid. A vehicle may be inside several geofences at once.
- Use PostGIS `ST_Covers` for containment so a point on a polygon boundary counts as inside. Do not replace this with `ST_Contains` or hand-written point-in-polygon logic.
- Use the GiST index on geofence geometry to support spatial candidate lookup.
- Entry and exit are transitions, not states. Compare the prior membership set with the new membership set.
- The first location update establishes a baseline and must not create entry/exit events because there is no previous location to compare.
- Preserve `entered_at` for memberships that continue. Insert only newly entered memberships and delete only exited memberships.
- Serialize concurrent updates for the same vehicle by locking its `vehicles` row with `SELECT ... FOR UPDATE` inside the location-update transaction. Keep location history, membership changes, and violation inserts atomic.
- Use the supplied GPS event timestamp for event/entry timestamps when the API provides it; do not invent undocumented request fields. The current assignment location request includes an ISO-8601 `timestamp`.
- Persist entry/exit violations in the database. They are the durable event history and must not be lost because a WebSocket client is disconnected.

## Current progress (last known; verify against the working tree)
- **M1 — Backend foundation:** implemented. Go project, config, PostGIS connection pool/migration, schema, Docker Compose and health endpoint exist.
- **M2 — Geofence and vehicle CRUD:** implemented. The user ran `go test -count=1 ./...` successfully after M2 corrections and committed those changes.
- **M3 — Vehicle location and geofence transitions:** implemented in the last reviewed project snapshot. Includes `POST /vehicles/location`, `GET /vehicles/location/{vehicle_id}`, historical location storage, `ST_Covers`, first-update baseline, membership set-diff, persisted violations, and vehicle-row locking. The service now retains generated violations internally with `json:"-"` so they can be used by M4 without changing the public response.
- **M3 verification is NOT yet approved.** The latest user-reported integration test failed because `TestLocationIntegration` found two geofences named `Integration Zone A` where it expected one. The likely cause is test fixture leakage/stale data from a prior run, consistent with valid overlapping-geofence behaviour. Do not weaken the product behaviour or change the test to accept arbitrary duplicates. Make test fixtures unique and clean up only the test's own rows.
- A proposed M3 test-fix ZIP was previously provided, but it is not known whether the user applied it. Inspect the actual working tree and test file before making assumptions.
- **M4–M8 are not yet implemented/approved.** M4 is next: alert configuration/listing, violation history API, and asynchronous WebSocket delivery. Frontend and deployment remain outstanding.

## M3 integration-test expectations
When fixing or extending repository integration tests:
- Make fixture IDs and names unique per test run (IDs are already generated; names should also be unique if assertions query by name).
- Register cleanup with `t.Cleanup` and delete only rows created by that test. Respect foreign-key dependencies or use a transaction/schema dedicated to the test.
- Do not delete shared developer data or truncate shared tables.
- Ensure the test database is migrated before assertions. The application currently runs migrations at startup; integration tests should explicitly use the migration mechanism or clearly require a migrated database.
- A missing/unavailable database may cause a clearly reported `t.Skip`, but verbose output must make the skip unmistakable. A skipped test is not a pass.
- Verify first update creates no violations; a subsequent outside-to-inside transition creates exactly one entry; inside-to-outside creates exactly one exit; remaining inside creates none; overlapping geofences are independently tracked.
- For concurrent requests, verify final membership, location count, and persisted violation count. Do not assume goroutine completion order equals GPS timestamp order unless ordering is explicitly implemented.

## M4 implementation guidance
Before coding, inspect the README, current migrations, models, repositories, services, handlers, and route registration. Implement only the next milestone unless the user asks otherwise.

Required endpoints:
- `POST /alerts/configure`: validate geofence, optional vehicle, and event type; persist an active rule; return the exact documented response.
- `GET /alerts`: list configured rules and support both documented filters. Rules applying to all vehicles must still be represented correctly (vehicle fields may be null as appropriate to the contract).
- `GET /violations/history`: query persisted entry/exit history with all documented filters, default limit 50, maximum 500, and the documented `total_count` and response shape.
- `/ws/alerts`: broadcast the documented event payload to multiple connected clients.

Alert/event design:
- Distinguish **violations/events** (every detected entry/exit, persisted as history) from **configured alert rules** (which decide which events should be delivered as alerts). Do not silently equate every violation with a configured alert.
- Match each transition against active rules for that geofence. A rule matches either the specific vehicle or all vehicles; `both` matches entry and exit.
- Persist durable records before attempting real-time delivery. A WebSocket outage must not erase history.
- WebSocket delivery must not block the location HTTP response. Use a bounded asynchronous delivery path and explicit logging/metrics for queue saturation or disconnected clients. Never silently drop the durable database record.
- Make the Hub safe under concurrent connect, disconnect, and broadcast. Either use a single goroutine as the sole owner of the client map, or use correct mutex discipline. Never mutate a map while holding only an `RLock`.
- Handle slow/dead clients so one client cannot stall broadcasts to all others. Support multiple browser tabs/clients.
- Do not invent fields in the WebSocket message. Match the README exactly.

## Frontend and submission plan (after backend milestones)
- React UI for geofence create/list/filter, vehicle register/list/current status, location updates, alert rule configuration/listing, live notifications, and violation history filters/pagination.
- Provide loading, error, empty, and success states; make the layout responsive.
- Use map polygons/markers and map interaction where practical; do not let map polish delay required functionality.
- Add `SETUP.md` with prerequisites, local/Docker startup, migrations, API examples, frontend usage, and architecture.
- Verify fresh-clone `docker compose up` behaviour.
- Build and push backend image to Docker Hub; deploy backend and frontend; configure production CORS and WebSocket `wss://` URL correctly.
- Keep the repository private and add all collaborators listed in the assignment README.
- Include the required 30–45 minute walkthrough video link in README and complete the submission form.

## Local commands and workflow
From the repository root:
- Start database: `docker compose up -d db`
- Start full local stack (once frontend is added/configured): `docker compose up --build`
- Backend tests: `cd backend` then `go test -count=1 -v ./...`
- Format Go: `gofmt -w ./...` (run from `backend`)
- Optional race check after relevant concurrency code: `go test -race -count=1 ./...` (integration tests require the test database)
- Inspect status before/after work: `git status --short`

After each milestone:
1. Summarize what changed and why.
2. List tests run and mark PASS/FAIL/SKIP distinctly.
3. Show exact local verification commands.
4. State any remaining limitations honestly.
5. Stop and wait for the user's review before starting the next milestone.
