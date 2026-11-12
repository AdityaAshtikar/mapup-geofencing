export interface VehicleLocationSyncMessage {
  type?: string;
  vehicleId?: string;
  sourceId?: string;
}

export function handleVehicleLocationSyncMessage(
  message: VehicleLocationSyncMessage | null | undefined,
  sourceId: string,
  invalidateVehicleLocation: (vehicleId: string) => void,
): boolean;
