export function resetLocationFormOnVehicleSwitch(currentVehicleId, nextVehicleId, nextTimestamp) {
  if (currentVehicleId === nextVehicleId) return null;
  return {
    latitude: "",
    longitude: "",
    timestamp: nextTimestamp,
    proposedLocation: null,
    locationUpdate: null,
    locationError: "",
  };
}

export function isFutureLocationTimestamp(timestamp, now = Date.now()) {
  const parsedTimestamp = new Date(timestamp).getTime();
  return Number.isFinite(parsedTimestamp) && parsedTimestamp > now;
}
