# MapUp Geofencing — Setup and Deployment

This guide covers local development, test database isolation, the API, and a production deployment route. The root `docker-compose.yml` is for local development and testing only. Its sample database passwords must never be reused in production.

## Contents

- [Prerequisites](#prerequisites)
- [Local setup](#local-setup)
- [Docker Compose](#docker-compose)
- [Integration tests](#integration-tests)
- [API overview](#api-overview)
- [API testing with PowerShell](#api-testing-with-powershell)
- [Frontend usage](#frontend-usage)
- [Architecture](#architecture)
- [WebSocket alerts](#websocket-alerts)
- [Production configuration and deployment](#production-deployment-details)
- [Verification commands](#verification-commands)

## Prerequisites

- Docker Desktop with Docker Compose v2
- Go 1.25 or newer for running the backend and Go tests on the host
- Node.js 22 and npm for running/building the frontend on the host
- A browser with WebSocket support

The backend Docker image uses a multi-stage build: Go compiles the service, then only the statically linked binary and runtime certificates/timezone data are copied into a small Alpine runtime image. The container runs as an unprivileged user and has an HTTP healthcheck.

## Repository layout

- `backend/cmd/server`: server setup, routing, startup migrations, and graceful shutdown
- `backend/internal`: handlers, services, repositories, models, configuration, and SQL migrations
- `frontend/src`: React pages, shared components, API client, and TypeScript API types
- `docker-compose.yml`: local development database, isolated PostGIS test database, and backend

## Local setup

From the repository root, start the local services:

```powershell
docker compose up -d db backend
```

The development database is exposed on `localhost:5432`; the backend is exposed on `http://localhost:8080`. Compose's development database uses the values shown in `docker-compose.yml` and `.env.example`; those values are intentionally for local use only. The backend applies any pending embedded SQL migrations to the configured database during startup. Check readiness with:

```powershell
Invoke-RestMethod http://localhost:8080/health
```

### Run backend directly on Windows

Start only the local database, then set the local development environment for the current PowerShell session:

```powershell
docker compose up -d db
$env:ENV = 'development'
$env:PORT = '8080'
$env:DATABASE_URL = 'postgres://postgres:postgres@localhost:5432/geofencing?sslmode=disable'
$env:ALLOWED_ORIGINS = 'http://localhost:5173,http://localhost:5174,http://localhost:3000'
Set-Location backend
go run ./cmd/server
```

The backend also accepts `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_MAX_CONN_LIFETIME`, and `DB_MAX_CONN_IDLE_TIME`. Their defaults are 25, 5, `1h`, and `30m`. Press Ctrl+C to exercise graceful shutdown.

### Run frontend

In a second terminal:

```powershell
Set-Location frontend
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm ci
npm run dev
```

Vite serves the app at `http://localhost:5173`. `VITE_API_BASE_URL` is the API origin, without an endpoint path. For local development it defaults to `http://localhost:8080`; for a production build it must be set explicitly. Vite embeds `VITE_*` values into browser code, so never put secrets in them.

## Docker Compose

Start the complete local backend and database stack:

```powershell
docker compose up --build
```

This starts the `db` service, applies migrations through the backend startup, and exposes the API on port 8080. Run the React development server separately as described above. To stop the local services without removing database volumes:

```powershell
docker compose down
```

Do not use `docker compose down -v` for routine shutdown: that removes local database volumes and their data.

The separate `test-db` service uses its own container, host port `5433`, database `mapup_test`, and Docker volume. It does not share the development database volume.

## Integration tests

Start the isolated PostGIS test database and set the explicit connection string:

```powershell
docker compose up -d test-db
$env:TEST_DATABASE_URL = 'postgres://postgres:postgres@localhost:5433/mapup_test?sslmode=disable'
Set-Location backend
go test -count=1 -v ./...
```

The integration tests skip clearly if `TEST_DATABASE_URL` is absent. They run migrations through the same embedded migration mechanism used by the server and clean up only the rows each test created. Never point `TEST_DATABASE_URL` at the development or production database.

## API overview

All HTTP responses include `time_ns`. The complete request/response contracts and examples remain in the assignment README below. The nine endpoints are:

| Method | Path                              | Purpose                                                                        |
| ------ | --------------------------------- | ------------------------------------------------------------------------------ |
| POST   | `/geofences`                      | Create a geofence polygon                                                      |
| GET    | `/geofences`                      | List geofences; optional `category`                                            |
| POST   | `/vehicles`                       | Register a vehicle                                                             |
| GET    | `/vehicles`                       | List vehicles                                                                  |
| POST   | `/vehicles/location`              | Record a location and detect transitions                                       |
| GET    | `/vehicles/location/{vehicle_id}` | Read latest location and memberships                                           |
| POST   | `/alerts/configure`               | Configure a geofence alert rule                                                |
| GET    | `/alerts`                         | List rules; optional `geofence_id` and `vehicle_id`                            |
| GET    | `/violations/history`             | Query persisted transitions; optional vehicle, geofence, date range, and limit |

API polygon coordinates are `[latitude, longitude]`. Polygons are closed rings; the backend converts to longitude/latitude order when constructing PostGIS geometry. Location events on the first update establish a baseline; later entry/exit transitions are persisted transactionally before matching notifications are published.

For complete endpoint schemas and response examples, see the [assignment API contract in README.md](README.md#api-endpoints). The examples below use `curl.exe` explicitly because Windows PowerShell also defines a `curl` alias. Creation requests write records to the selected database; use local development for experiments and avoid creating sample data in production unless intended.

## API testing with PowerShell

Open PowerShell at any directory and set the local API base URL:

```powershell
$API = "http://localhost:8080"
```

Run the create requests before requests that use their IDs. Each creation response is parsed below, and the returned IDs are stored for later examples. The sample geofence is a closed polygon near Bengaluru; its coordinate pairs use the API order `[latitude, longitude]`.

### 1. Create a geofence — `POST /geofences`

```powershell
$geofenceBody = @'
{
  "name": "Assessment Delivery Zone",
  "description": "Sample zone for local API walkthrough",
  "coordinates": [
    [12.9700, 77.5900],
    [12.9800, 77.5900],
    [12.9800, 77.6000],
    [12.9700, 77.6000],
    [12.9700, 77.5900]
  ],
  "category": "delivery_zone"
}
'@
$createdGeofence = curl.exe -sS -X POST "$API/geofences" -H "Content-Type: application/json" --data-raw $geofenceBody | ConvertFrom-Json
$geofenceId = $createdGeofence.id
$createdGeofence
```

### 2. List geofences — `GET /geofences`

```powershell
curl.exe -sS "$API/geofences" | ConvertFrom-Json
```

### 3. Filter geofences — `GET /geofences?category=delivery_zone`

```powershell
curl.exe -sS "$API/geofences?category=delivery_zone" | ConvertFrom-Json
```

### 4. Register a vehicle — `POST /vehicles`

Vehicle numbers are unique. Change the sample number if it already exists in your local database.

```powershell
$vehicleBody = @'
{
  "vehicle_number": "KA-05-MU-8246",
  "driver_name": "Asha Rao",
  "vehicle_type": "van",
  "phone": "+919876543210"
}
'@
$createdVehicle = curl.exe -sS -X POST "$API/vehicles" -H "Content-Type: application/json" --data-raw $vehicleBody | ConvertFrom-Json
$vehicleId = $createdVehicle.id
$createdVehicle
```

### 5. List vehicles — `GET /vehicles`

```powershell
curl.exe -sS "$API/vehicles" | ConvertFrom-Json
```

### 6. Submit a location — `POST /vehicles/location`

The timestamp is generated at request time in UTC, rather than copied from a fixed example. The first location establishes the vehicle's geofence-membership baseline and intentionally creates no entry or exit event. This first point is outside the sample polygon:

```powershell
$locationBody = @{
  vehicle_id = $vehicleId
  latitude = 12.9500
  longitude = 77.5500
  timestamp = [DateTime]::UtcNow.ToString("o")
} | ConvertTo-Json -Compress
curl.exe -sS -X POST "$API/vehicles/location" -H "Content-Type: application/json" --data-raw $locationBody | ConvertFrom-Json
```

After configuring a rule in step 8, submit an inside point to generate an entry transition. Generate a fresh timestamp for every location request:

```powershell
$locationBody = @{
  vehicle_id = $vehicleId
  latitude = 12.9750
  longitude = 77.5950
  timestamp = [DateTime]::UtcNow.ToString("o")
} | ConvertTo-Json -Compress
curl.exe -sS -X POST "$API/vehicles/location" -H "Content-Type: application/json" --data-raw $locationBody | ConvertFrom-Json
```

### 7. Read a vehicle's current location — `GET /vehicles/location/{vehicle_id}`

`$vehicleId` comes from the vehicle creation response in step 4.

```powershell
curl.exe -sS "$API/vehicles/location/$vehicleId" | ConvertFrom-Json
```

### 8. Configure an alert rule — `POST /alerts/configure`

`$geofenceId` and `$vehicleId` come from the creation responses in steps 1 and 4. Omit `vehicle_id` from the JSON body to configure the rule for all vehicles.

```powershell
$alertBody = @{
  geofence_id = $geofenceId
  vehicle_id = $vehicleId
  event_type = "both"
} | ConvertTo-Json -Compress
curl.exe -sS -X POST "$API/alerts/configure" -H "Content-Type: application/json" --data-raw $alertBody | ConvertFrom-Json
```

An identical rule is rejected as a duplicate. Restricted-zone geofences generate entry and exit alerts for all vehicles automatically; they do not require a configured rule.

To configure this for all vehicles, omit the optional `vehicle_id` field:

```powershell
$allVehicleAlertBody = @{
  geofence_id = $geofenceId
  event_type = "both"
} | ConvertTo-Json -Compress
curl.exe -sS -X POST "$API/alerts/configure" -H "Content-Type: application/json" --data-raw $allVehicleAlertBody | ConvertFrom-Json
```

### 9. List alert rules — `GET /alerts`

```powershell
curl.exe -sS "$API/alerts" | ConvertFrom-Json
```

### 10. Filter alert rules — `GET /alerts?geofence_id=…&vehicle_id=…`

```powershell
$alertFilterUrl = "$API/alerts?geofence_id=$geofenceId&vehicle_id=$vehicleId"
curl.exe -sS $alertFilterUrl | ConvertFrom-Json
```

All-vehicle rules have `vehicle_id: null` and `vehicle_number: null` in the response. When filtering by vehicle, the API also returns matching all-vehicle rules.

### 11. Query violation history — `GET /violations/history`

All filters are optional. This example filters by the IDs created above and a dynamically generated UTC date range. The default `limit` is 50 and the maximum is 500.

```powershell
$startDate = [DateTime]::UtcNow.AddDays(-1).ToString("o")
$endDate = [DateTime]::UtcNow.ToString("o")
$historyUrl = "$API/violations/history?vehicle_id=$vehicleId&geofence_id=$geofenceId&start_date=$startDate&end_date=$endDate&limit=50"
curl.exe -sS $historyUrl | ConvertFrom-Json
```

The response includes `total_count`. The endpoint has no offset parameter; it returns the newest matching records up to the requested limit, capped at 500.

### Test the WebSocket in a browser

Start the local backend, open the browser developer console, and run:

```javascript
const socket = new WebSocket("ws://localhost:8080/ws/alerts");
socket.onopen = () => console.log("Connected to MapUp alerts");
socket.onmessage = (event) => console.log("Alert:", JSON.parse(event.data));
socket.onclose = () => console.log("Alert connection closed");
```

Keep the console open, configure a matching rule, then submit a location update that causes an entry or exit. Use `socket.close()` to disconnect. On the deployed HTTPS site, the equivalent URL uses `wss://mapup-geofencing-api.onrender.com/ws/alerts`.

For a read-only production smoke check, use the deployed backend URL without creating production records:

```powershell
$PROD_API = "https://mapup-geofencing-api.onrender.com"
curl.exe -sS "$PROD_API/health" | ConvertFrom-Json
```

## Frontend usage

Open the frontend at `http://localhost:5173` locally or use the [deployed frontend](https://mapup-geofencing.vercel.app). The Dashboard checks `GET /health` and shows whether the API/database is reachable. If it reports unavailable, check the backend service and the frontend's `VITE_API_BASE_URL` setting.

- **Geofences:** Open Geofences, enter a name, optional description, and category. Click the map to add polygon vertices or enter coordinate pairs in the coordinate editor. Use at least three unique points, then finish/close the polygon before saving. The supported categories are `delivery_zone`, `restricted_zone`, `toll_zone`, and `customer_area`. Existing geofences can be filtered by category and selected to focus the map.
- **Vehicles:** Register a vehicle with its number, driver, type, and phone. Select a vehicle, then enter latitude/longitude or click the map to choose a proposed point. The form records the timestamp automatically at submission in UTC; there is no manual timestamp field. The map and vehicle cards show known locations and geofence memberships.
- **First location and transitions:** The first recorded location for a vehicle establishes its current membership baseline and creates no entry/exit event. Later updates are compared with the previous membership set; new memberships create entry events and removed memberships create exit events. Overlapping geofences are tracked independently. Historical updates are retained in location history but do not change the current location/state or create live transition events.
- **Alert rules:** On Alerts, choose a geofence, optionally choose a vehicle (blank means all vehicles), then select entry, exit, or both. Restricted zones are monitored automatically for entry and exit by all vehicles. Other categories use configured rules. Existing rules can be filtered by geofence and vehicle; the backend does not provide edit/delete actions.
- **Global Live Alerts:** The application shell's Live Alerts panel shows WebSocket connection state and recent live events. The Alerts page also provides a recent feed. The active browser tab receives live events; reconnects do not replay missed alerts, so use violation history for durable records. Location updates made in another tab are synchronized to active Vehicles pages using browser cross-tab messaging, with a storage-event fallback. Desktop-notification deduplication coordinates tabs where browser locking/storage support permits it; its local-storage fallback is best-effort.
- **Desktop notifications:** On Dashboard, inspect the browser permission state and click **Enable Notifications** to request permission. Permission is never requested automatically. The preference is saved in local storage and can be disabled there. If permission is denied, enable it in the browser's site settings. Notifications are generated only for live WebSocket alerts while the application is open, not for history loaded from the API.
- **Violation history:** Use the History page to filter by vehicle, geofence, and local start/end dates. Results are sent as RFC3339 timestamps and ordered newest first. Load more in pages of 50; the API's 500-record maximum and lack of offset mean older matching records cannot be paged beyond that cap.

## Architecture

The backend separates HTTP handlers (request/response and timing), services (validation and business flow), and repositories (SQL/PostGIS). Go services use pgx to access PostgreSQL with PostGIS. Closed API polygons and GPS points use `[latitude, longitude]`; repository helpers explicitly convert to PostGIS/GeoJSON `[longitude, latitude]`. Spatial containment uses indexed PostGIS geometry checks with `ST_Covers`, which includes points on a polygon boundary.

Location writes lock the vehicle row and run location history, membership changes, and violation inserts in a database transaction. Membership set differences identify entry and exit transitions. After commit, a bounded asynchronous dispatcher matches persisted violations to configured rules (plus the automatic restricted-zone policy) and publishes matching events to the WebSocket hub. The hub's single owner goroutine manages the client map; bounded client queues prevent slow consumers from blocking the location request. Queue saturation is logged, while database violation history remains durable.

The frontend is React/TypeScript built by Vite, with React Router for routes, TanStack Query for API state/cache, and Leaflet/React Leaflet for maps. The shared application shell hosts an `AlertProvider`, which owns the single in-app WebSocket feed used by the Live Alerts panel, toasts, and Alerts page. Query mutations update relevant caches and cross-tab vehicle-location messages keep other open Vehicles pages current. Browser desktop notifications are a separate foreground Web Notifications API feature; there is no service worker or Push API.

```mermaid
flowchart LR
  UI[React pages and Leaflet maps] -->|REST requests| H[Go HTTP handlers]
  H --> S[Go services]
  S --> R[Repositories and transactions]
  R --> DB[(PostgreSQL and PostGIS)]
  R -->|persisted violations| S
  S -->|after commit| Q[Async alert dispatcher]
  Q -->|match configured rules| DB
  Q --> HUB[WebSocket hub]
  HUB -->|matching live events| UI
```

## WebSocket alerts

Connect to `/ws/alerts` at the backend. Local development uses `ws://localhost:8080/ws/alerts`; a public HTTPS deployment uses `wss://<backend-host>/ws/alerts`. The frontend derives the WebSocket scheme from `VITE_API_BASE_URL`. The event structure is documented in the assignment README and is shared with the frontend `AlertEvent` type. The browser reconnects with exponential backoff; a reconnect does not replay missed messages, so persisted violation history remains the durable record.

## Production environment variables

Set these in the backend hosting provider's environment/secret interface, never in a committed `.env` file:

| Variable                | Required                 | Notes                                                                                |
| ----------------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| `ENV`                   | Yes                      | Set to `production`; this disables local database/CORS fallbacks                     |
| `PORT`                  | Yes on hosting platforms | Use the platform-assigned port (Render supplies `PORT`)                              |
| `DATABASE_URL`          | Yes                      | PostgreSQL URL for a PostGIS-enabled database; keep credentials in provider settings |
| `ALLOWED_ORIGINS`       | Yes                      | Comma-separated exact HTTPS frontend origins, without paths or trailing slashes      |
| `DB_MAX_CONNS`          | No                       | Connection-pool maximum; default 25                                                  |
| `DB_MIN_CONNS`          | No                       | Connection-pool minimum; default 5                                                   |
| `DB_MAX_CONN_LIFETIME`  | No                       | Default `1h`                                                                         |
| `DB_MAX_CONN_IDLE_TIME` | No                       | Default `30m`                                                                        |

Production startup fails with a clear error if the database URL or HTTPS CORS origins are missing/invalid. The app applies migrations before it starts listening; a migration failure prevents startup. `/health` pings PostgreSQL and returns 503 if the database is unavailable.

The backend listens on `PORT` (default 8080) and supports SIGTERM/SIGINT graceful shutdown. `backend/.env.production.example` lists non-secret setting names. Do not fill it with real credentials.

## Production deployment details

The application is deployed with a Vercel frontend, a containerized Render backend, and a PostgreSQL database with PostGIS support.

- **Frontend:** [https://mapup-geofencing.vercel.app](https://mapup-geofencing.vercel.app)
- **Backend API:** [https://mapup-geofencing-api.onrender.com](https://mapup-geofencing-api.onrender.com)
- **Backend image repository:** [Docker Hub — mapup-geofencing-backend](https://hub.docker.com/r/adityaashtikar/mapup-geofencing-backend)

The Docker Hub repository link is provided, but this checkout does not verify a specific published tag. Select a tag shown on its Tags page before pulling or deploying an image; no tag is asserted here. Do not infer that an image was published from the repository URL alone.

### Production environment settings

Production secrets and connection values belong in the Render/Vercel provider settings. Do not commit them or put them in frontend variables. The backend reads `ENV`, `PORT`, `DATABASE_URL`, `ALLOWED_ORIGINS`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_MAX_CONN_LIFETIME`, and `DB_MAX_CONN_IDLE_TIME`. Set `ENV=production`, use Render's assigned `PORT`, provide the Render PostGIS database URL as `DATABASE_URL`, and set `ALLOWED_ORIGINS=https://mapup-geofencing.vercel.app`. The app runs its existing migrations at backend startup before listening.

The frontend build reads `VITE_API_BASE_URL`; set it to `https://mapup-geofencing-api.onrender.com` in Vercel and rebuild after changing it. It is a public API origin, not a secret. The frontend derives `wss://` from this HTTPS URL for `/ws/alerts`. Render health checks should use `/health`.

### Build and publish the backend image (PowerShell)

The image naming convention is `adityaashtikar/mapup-geofencing-backend:<tag>`. First choose a real tag shown in Docker Hub or a new release tag approved for publishing; do not use an assumed existing tag. Docker prompts for credentials interactively. Use a Docker Hub access token through `docker login`, never put it in a command or file.

```powershell
$env:IMAGE_TAG = '<choose-a-release-tag>'
docker login --username adityaashtikar
docker build -t "adityaashtikar/mapup-geofencing-backend:$($env:IMAGE_TAG)" ./backend
docker push "adityaashtikar/mapup-geofencing-backend:$($env:IMAGE_TAG)"
```

Only run `docker push` when intentionally publishing and after reviewing the image name and tag. For a Render service configured to use the image, select that same exact tag and configure any private-registry access in Render's credential interface.

### Deployment checks and provider documentation

After changing provider settings, verify `GET /health`, a browser API request from the deployed frontend, and `wss://mapup-geofencing-api.onrender.com/ws/alerts`. Provider account access, billing, and credentials are managed outside this repository.

Provider references:

- [Render Docker services](https://render.com/docs/docker)
- [Render health checks](https://render.com/docs/health-checks)
- [Render WebSockets](https://render.com/docs/websocket)
- [Render PostgreSQL extensions](https://render.com/docs/postgresql-extensions)
- [Vercel Vite deployment](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel environment variables](https://vercel.com/docs/environment-variables)

## Verification commands

Run these from PowerShell. Backend unit tests do not require a database; integration tests use only the separately configured `mapup_test` database. Set `TEST_DATABASE_URL` as described in [Integration tests](#integration-tests) before expecting the PostGIS tests to run.

```powershell
Push-Location backend
go test -count=1 ./...
go vet ./...
Pop-Location

Push-Location frontend
npm ci
npm test
npm run typecheck
npm run build
Pop-Location

docker compose config
git diff --check
```

Vite emits the frontend bundle in `frontend/dist`; routes are loaded on demand so map-heavy pages do not need to be downloaded with the dashboard's initial view.
