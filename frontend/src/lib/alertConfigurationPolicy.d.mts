import type { Geofence } from "../types/api";

export function alertConfigurationPolicy(geofence: Geofence | undefined): {
  mode: "automatic" | "configurable";
  notice: string;
};
