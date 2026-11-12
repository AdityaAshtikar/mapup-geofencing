export type GeofenceCategory =
  | "delivery_zone"
  | "restricted_zone"
  | "toll_zone"
  | "customer_area";

export type AlertEventType = "entry" | "exit" | "both";
export type ViolationEventType = "entry" | "exit";
export type Coordinate = [latitude: number, longitude: number];

export interface ApiErrorResponse {
  error: string;
  time_ns: string;
}

export interface HealthResponse {
  status: string;
  database: string;
  timestamp: string;
  time_ns: string;
}

export interface Geofence {
  id: string;
  name: string;
  description?: string;
  coordinates: Coordinate[];
  category: GeofenceCategory;
  created_at: string;
}

export interface CreateGeofenceRequest {
  name: string;
  description?: string;
  coordinates: Coordinate[];
  category: GeofenceCategory;
}

export interface CreateGeofenceResponse {
  id: string;
  name: string;
  status: string;
  time_ns: string;
}

export interface GeofenceListResponse {
  geofences: Geofence[];
  time_ns: string;
}

export interface Vehicle {
  id: string;
  vehicle_number: string;
  driver_name: string;
  vehicle_type: string;
  phone: string;
  status: string;
  created_at: string;
}

export interface RegisterVehicleRequest {
  vehicle_number: string;
  driver_name: string;
  vehicle_type: string;
  phone: string;
}

export interface RegisterVehicleResponse {
  id: string;
  vehicle_number: string;
  status: string;
  time_ns: string;
}

export interface VehicleListResponse {
  vehicles: Vehicle[];
  time_ns: string;
}

export interface UpdateVehicleLocationRequest {
  vehicle_id: string;
  latitude: number;
  longitude: number;
  timestamp: string;
}

export interface CurrentGeofenceStatus {
  geofence_id: string;
  geofence_name: string;
  status: "inside";
}

export interface UpdateVehicleLocationResponse {
  vehicle_id: string;
  location_updated: boolean;
  current_geofences: CurrentGeofenceStatus[];
  time_ns: string;
}

export interface CurrentGeofence {
  geofence_id: string;
  geofence_name: string;
  category: GeofenceCategory;
}

export interface CurrentLocation {
  latitude: number;
  longitude: number;
  timestamp: string;
}

export interface VehicleLocationResponse {
  vehicle_id: string;
  vehicle_number: string;
  current_location: CurrentLocation | null;
  current_geofences: CurrentGeofence[];
  time_ns: string;
}

export interface ConfigureAlertRequest {
  geofence_id: string;
  vehicle_id?: string;
  event_type: AlertEventType;
}

export interface ConfigureAlertResponse {
  alert_id: string;
  geofence_id: string;
  vehicle_id: string | null;
  event_type: AlertEventType;
  status: string;
  time_ns: string;
}

export interface AlertRule {
  alert_id: string;
  geofence_id: string;
  geofence_name: string;
  vehicle_id: string | null;
  vehicle_number: string | null;
  event_type: AlertEventType;
  status: string;
  created_at: string;
}

export interface AlertListResponse {
  alerts: AlertRule[];
  time_ns: string;
}

export interface Violation {
  id: string;
  vehicle_id: string;
  vehicle_number: string;
  geofence_id: string;
  geofence_name: string;
  event_type: ViolationEventType;
  latitude: number;
  longitude: number;
  timestamp: string;
}

export interface ViolationHistoryParams {
  vehicle_id?: string;
  geofence_id?: string;
  start_date?: string;
  end_date?: string;
  limit?: number;
}

export interface ViolationHistoryResponse {
  violations: Violation[];
  total_count: number;
  time_ns: string;
}

export interface AlertEvent {
  event_id: string;
  event_type: ViolationEventType;
  timestamp: string;
  vehicle: {
    vehicle_id: string;
    vehicle_number: string;
    driver_name: string;
  };
  geofence: {
    geofence_id: string;
    geofence_name: string;
    category: GeofenceCategory;
  };
  location: {
    latitude: number;
    longitude: number;
  };
}
