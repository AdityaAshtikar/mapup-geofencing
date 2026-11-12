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
