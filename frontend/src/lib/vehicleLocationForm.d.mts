export interface VehicleLocationFormReset {
  latitude: string;
  longitude: string;
  timestamp: string;
  proposedLocation: null;
  locationUpdate: null;
  locationError: string;
}
export function resetLocationFormOnVehicleSwitch(currentVehicleId: string, nextVehicleId: string, nextTimestamp: string): VehicleLocationFormReset | null;
export function isFutureLocationTimestamp(timestamp: string, now?: number): boolean;
