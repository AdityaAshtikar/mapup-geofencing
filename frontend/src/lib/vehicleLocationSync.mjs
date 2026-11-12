export function handleVehicleLocationSyncMessage(message, sourceId, applyLocationUpdate) {
  if (
    message?.type !== "vehicle-location-updated"
    || typeof message.vehicleId !== "string"
    || message.vehicleId.trim() === ""
    || typeof message.sourceId !== "string"
    || message.sourceId === sourceId
    || message.update?.vehicle_id !== message.vehicleId
    || !message.update.current_location
  ) {
    return false;
  }

  applyLocationUpdate(message.update);
  return true;
}
