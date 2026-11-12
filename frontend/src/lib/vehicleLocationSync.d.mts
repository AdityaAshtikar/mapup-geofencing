import type { UpdateVehicleLocationResponse } from "../types/api";

export interface VehicleLocationSyncMessage {
  type?: string;
  vehicleId?: string;
  sourceId?: string;
  update?: UpdateVehicleLocationResponse;
}

export function handleVehicleLocationSyncMessage(
  message: VehicleLocationSyncMessage | null | undefined,
  sourceId: string,
  applyLocationUpdate: (update: UpdateVehicleLocationResponse) => void,
): boolean;
