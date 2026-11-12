export function resetLocationFormOnVehicleSwitch(currentVehicleId, nextVehicleId) {
  if (currentVehicleId === nextVehicleId) return null;
  return {
    latitude: "",
    longitude: "",
    proposedLocation: null,
    locationUpdate: null,
    locationError: "",
  };
}
export function createLocationUpdateRequest(vehicleId, latitude, longitude, submittedAt = new Date()) {
  return {
    vehicle_id: vehicleId,
    latitude,
    longitude,
    timestamp: submittedAt.toISOString(),
  };
}
