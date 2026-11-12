export interface VehicleLocationFormReset {
  latitude: string;
  longitude: string;
  proposedLocation: null;
  locationUpdate: null;
  locationError: string;
}
export function resetLocationFormOnVehicleSwitch(currentVehicleId: string, nextVehicleId: string): VehicleLocationFormReset | null;
export function createLocationUpdateRequest(vehicleId: string, latitude: number, longitude: number, submittedAt?: Date): {
  vehicle_id: string;
  latitude: number;
  longitude: number;
  timestamp: string;
};
