# MapUp Geofencing — Setup and Deployment

This guide covers local development, test database isolation, the API, and a production deployment route. The root `docker-compose.yml` is for local development and testing only. Its sample database passwords must never be reused in production.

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
$env:ALLOWED_ORIGINS = 'http://localhost:5173,http://localhost:3000'
Set-Location backend
go run ./cmd/server
```

The backend also accepts `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_MAX_CONN_LIFETIME`, and `DB_MAX_CONN_IDLE_TIME`. Their defaults are 25, 5, `1h`, and `30m`. Press Ctrl+C to exercise graceful shutdown.

### Run frontend

In a second terminal:

```powershell
Set-Location frontend
Copy-Item .env.example .env.local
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

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/geofences` | Create a geofence polygon |
| GET | `/geofences` | List geofences; optional `category` |
| POST | `/vehicles` | Register a vehicle |
| GET | `/vehicles` | List vehicles |
| POST | `/vehicles/location` | Record a location and detect transitions |
| GET | `/vehicles/location/{vehicle_id}` | Read latest location and memberships |
| POST | `/alerts/configure` | Configure a geofence alert rule |
| GET | `/alerts` | List rules; optional `geofence_id` and `vehicle_id` |
| GET | `/violations/history` | Query persisted transitions; optional vehicle, geofence, date range, and limit |

API polygon coordinates are `[latitude, longitude]`. Polygons are closed rings; the backend converts to longitude/latitude order when constructing PostGIS geometry. Location events on the first update establish a baseline; later entry/exit transitions are persisted transactionally before matching notifications are published.

## WebSocket alerts

Connect to `/ws/alerts` at the backend. Local development uses `ws://localhost:8080/ws/alerts`; a public HTTPS deployment uses `wss://<backend-host>/ws/alerts`. The frontend derives the WebSocket scheme from `VITE_API_BASE_URL`. The event structure is documented in the assignment README and is shared with the frontend `AlertEvent` type. The browser reconnects with exponential backoff; a reconnect does not replay missed messages, so persisted violation history remains the durable record.

## Production environment variables

Set these in the backend hosting provider's environment/secret interface, never in a committed `.env` file:

| Variable | Required | Notes |
| --- | --- | --- |
| `ENV` | Yes | Set to `production`; this disables local database/CORS fallbacks |
| `PORT` | Yes on hosting platforms | Use the platform-assigned port (Render supplies `PORT`) |
| `DATABASE_URL` | Yes | PostgreSQL URL for a PostGIS-enabled database; keep credentials in provider settings |
| `ALLOWED_ORIGINS` | Yes | Comma-separated exact HTTPS frontend origins, without paths or trailing slashes |
| `DB_MAX_CONNS` | No | Connection-pool maximum; default 25 |
| `DB_MIN_CONNS` | No | Connection-pool minimum; default 5 |
| `DB_MAX_CONN_LIFETIME` | No | Default `1h` |
| `DB_MAX_CONN_IDLE_TIME` | No | Default `30m` |

Production startup fails with a clear error if the database URL or HTTPS CORS origins are missing/invalid. The app applies migrations before it starts listening; a migration failure prevents startup. `/health` pings PostgreSQL and returns 503 if the database is unavailable.

The backend listens on `PORT` (default 8080) and supports SIGTERM/SIGINT graceful shutdown. `backend/.env.production.example` lists non-secret setting names. Do not fill it with real credentials.

## Production deployment route

The recommended straightforward deployment is:

1. **PostGIS database: Render Postgres.** Create a managed PostgreSQL database and enable PostGIS with `CREATE EXTENSION postgis;` using the database's SQL/psql access. Render documents PostGIS as a supported extension for PostgreSQL 13 and later. Review the current database plan and cost before creating the resource. Copy the provider's private/internal connection URL for the backend's `DATABASE_URL` setting.
2. **Backend: Render Web Service using the repository's Dockerfile.** Connect the private Git repository with an account authorized to access it, select Docker, and use `backend` as the Docker build context/root directory (or set the Dockerfile path to `backend/Dockerfile` from the repository root, depending on the dashboard flow). Set health check path `/health`, `ENV=production`, `PORT` to the Render-assigned port (normally supplied as `10000`), `DATABASE_URL` from the database dashboard, and `ALLOWED_ORIGINS` after the frontend URL is known. Render supports inbound WebSockets on web services.
3. **Backend image requirement: Docker Hub.** The assignment asks for a built and pushed backend image. The Dockerfile can be built and published separately after choosing a Docker Hub namespace and tag. Publishing is an external action; no image is published by this setup task.
4. **Frontend: Vercel.** Import the repository, set the project root to `frontend`, use `npm run build` as the build command and `dist` as the output directory. `frontend/vercel.json` rewrites SPA route requests to `index.html`, so browser refreshes on client routes work. Set `VITE_API_BASE_URL` to the deployed backend HTTPS origin, for example `https://<backend-service>.onrender.com`, then deploy. This is a public build-time value, not a secret. A change to it requires a new frontend build/deployment.
5. **CORS/WebSocket check.** Set backend `ALLOWED_ORIGINS` to the exact deployed Vercel origin such as `https://<project>.vercel.app` (no path or trailing slash), redeploy/restart the backend, and verify `/health`, a browser API request, and `wss://<backend-host>/ws/alerts`.

Render supports Docker services, configurable environment variables, HTTP health checks, and PostGIS on its managed PostgreSQL. Vercel supports Vite builds and `dist` output. See the provider docs for current account, plan, and billing details:

- [Render Docker services](https://render.com/docs/docker)
- [Render health checks](https://render.com/docs/health-checks)
- [Render WebSockets](https://render.com/docs/websocket)
- [Render PostgreSQL extensions](https://render.com/docs/postgresql-extensions)
- [Vercel Vite deployment](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel environment variables](https://vercel.com/docs/environment-variables)

### Build and publish the backend image (PowerShell)

Choose your own Docker Hub account and version tag. Docker asks for credentials interactively; use a Docker Hub access token through `docker login` rather than putting it in a command or file.

```powershell
$env:DOCKERHUB_USERNAME = '<your-dockerhub-username>'
$env:IMAGE_TAG = '1.0.0'
docker login --username $env:DOCKERHUB_USERNAME
docker build -t "$($env:DOCKERHUB_USERNAME)/mapup-geofencing-backend:$($env:IMAGE_TAG)" ./backend
docker push "$($env:DOCKERHUB_USERNAME)/mapup-geofencing-backend:$($env:IMAGE_TAG)"
```

Replace the placeholders with your own namespace and release tag. Review the final image name before pushing. If deploying from the published image, configure the Render service to pull that exact image and supply its registry access through Render's credential UI if the Docker Hub repository is private.

### Accounts and external steps

Deployment requires access to the private Git repository plus accounts for Render, Vercel, and Docker Hub. Creating a managed Postgres database or paid service can incur charges. No account was accessed, no resource was provisioned, no image was pushed, and no external deployment was performed as part of this preparation. Confirm the provider plans and charges before creating resources. Never send passwords or access tokens in chat or add them to source files.

## Frontend bundle

Routes are loaded on demand so the map-heavy Geofence and Vehicle pages do not have to be downloaded for the dashboard's first render. Review the Vite build output after `npm run build`; browser-facing map tiles and the API origin are separate from private server credentials.

