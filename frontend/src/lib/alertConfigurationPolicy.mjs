const RESTRICTED_ZONE_NOTICE = "Entry and exit alerts are enabled for all vehicles in restricted zones. A separate alert rule is not required.";

export function alertConfigurationPolicy(geofence) {
  if (geofence?.category === "restricted_zone") {
    return { mode: "automatic", notice: RESTRICTED_ZONE_NOTICE };
  }
  return { mode: "configurable", notice: "" };
}
