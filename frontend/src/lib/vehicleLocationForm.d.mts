export interface VehicleLocationFormReset {
  latitude: string;
  longitude: string;
  proposedLocation: null;
  locationUpdate: null;
  locationError: string;
}
export function resetLocationFormOnVehicleSwitch(currentVehicleId: string, nextVehicleId: string): VehicleLocationFormReset | null;
