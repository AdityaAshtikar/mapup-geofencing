export function handleVehicleLocationSyncMessage(message, sourceId, invalidateVehicleLocation) {
  if (
    message?.type !== "vehicle-location-updated"
    || typeof message.vehicleId !== "string"
    || message.vehicleId.trim() === ""
    || typeof message.sourceId !== "string"
    || message.sourceId === sourceId
  ) {
    return false;
  }

  invalidateVehicleLocation(message.vehicleId);
  return true;
}
