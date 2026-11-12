import type {
  AlertListResponse,
  ApiErrorResponse,
  ConfigureAlertRequest,
  ConfigureAlertResponse,
  CreateGeofenceRequest,
  CreateGeofenceResponse,
  GeofenceListResponse,
  HealthResponse,
  RegisterVehicleRequest,
  RegisterVehicleResponse,
  UpdateVehicleLocationRequest,
  UpdateVehicleLocationResponse,
  VehicleListResponse,
  VehicleLocationResponse,
  ViolationHistoryParams,
  ViolationHistoryResponse,
} from "../types/api";

const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
const developmentBaseUrl = import.meta.env.DEV ? "http://localhost:8080" : "";
export const API_BASE_URL = (configuredBaseUrl || developmentBaseUrl).replace(/\/+$/, "");

export class ApiError extends Error {
  readonly status: number;
  readonly timeNs?: string;

  constructor(message: string, status: number, timeNs?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.timeNs = timeNs;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_BASE_URL) {
    throw new ApiError("VITE_API_BASE_URL must be set for a production build.", 0);
  }

  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError("Unable to reach the MapUp API. Check that the backend is running.", 0);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const errorBody = payload as Partial<ApiErrorResponse> | null;
    throw new ApiError(
      errorBody?.error || `Request failed with status ${response.status}`,
      response.status,
      errorBody?.time_ns,
    );
  }

  return payload as T;
}

function queryString(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if ((typeof value === "string" && value !== "") || typeof value === "number") {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

function post<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export const api = {
  health: () => request<HealthResponse>("/health"),
  listGeofences: (category?: string) =>
    request<GeofenceListResponse>(`/geofences${queryString({ category })}`),
  createGeofence: (input: CreateGeofenceRequest) =>
    post<CreateGeofenceResponse>("/geofences", input),
  listVehicles: () => request<VehicleListResponse>("/vehicles"),
  registerVehicle: (input: RegisterVehicleRequest) => post<RegisterVehicleResponse>("/vehicles", input),
  updateVehicleLocation: (input: UpdateVehicleLocationRequest) =>
    post<UpdateVehicleLocationResponse>("/vehicles/location", input),
  getVehicleLocation: (vehicleId: string) =>
    request<VehicleLocationResponse>(`/vehicles/location/${encodeURIComponent(vehicleId)}`),
  configureAlert: (input: ConfigureAlertRequest) =>
    post<ConfigureAlertResponse>("/alerts/configure", input),
  listAlerts: (filters: { geofence_id?: string; vehicle_id?: string } = {}) =>
    request<AlertListResponse>(`/alerts${queryString(filters)}`),
  violationHistory: (filters: ViolationHistoryParams = {}) =>
    request<ViolationHistoryResponse>(`/violations/history${queryString(filters)}`),
};
