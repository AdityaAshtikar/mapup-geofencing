import type { QueryClient } from "@tanstack/react-query";
import type {
  ConfigureAlertResponse,
  CreateGeofenceResponse,
  Geofence,
  RegisterVehicleResponse,
  UpdateVehicleLocationResponse,
  Vehicle,
} from "../types/api";

export function updateVehicleListCache(queryClient: QueryClient, created: RegisterVehicleResponse): Promise<void>;
export function updateGeofenceCaches(queryClient: QueryClient, created: CreateGeofenceResponse): Promise<void>;
export function updateAlertCaches(queryClient: QueryClient, created: ConfigureAlertResponse): Promise<void>;
export function updateVehicleLocationCache(
  queryClient: QueryClient,
  result: UpdateVehicleLocationResponse,
  vehicles: Vehicle[],
  geofences: Geofence[],
): Promise<void>;
