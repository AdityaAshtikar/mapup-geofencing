import assert from "node:assert/strict";
import test from "node:test";
import { handleVehicleLocationSyncMessage } from "./vehicleLocationSync.mjs";

const update = {
  vehicle_id: "vehicle-a", location_updated: true,
  current_location: { latitude: 1, longitude: 2, timestamp: "2026-11-13T10:00:00Z" },
  current_geofences: [], time_ns: "1",
};

test("originating tab ignores its own broadcast after updating its cache locally", () => {
  const applied = [];
  const ownMessage = { type: "vehicle-location-updated", vehicleId: "vehicle-a", sourceId: "tab-a", update };

  assert.equal(handleVehicleLocationSyncMessage(ownMessage, "tab-a", (value) => applied.push(value)), false);
  applied.push(update); // The mutation applies its canonical POST response locally.
  assert.deepEqual(applied, [update]);
});

test("another tab applies canonical location data once and ignores malformed messages", () => {
  const applied = [];
  const otherTabMessage = { type: "vehicle-location-updated", vehicleId: "vehicle-a", sourceId: "tab-a", update };

  assert.equal(handleVehicleLocationSyncMessage(otherTabMessage, "tab-b", (value) => applied.push(value)), true);
  assert.equal(handleVehicleLocationSyncMessage({ ...otherTabMessage, type: "other-event" }, "tab-b", (value) => applied.push(value)), false);
  assert.equal(handleVehicleLocationSyncMessage({ ...otherTabMessage, update: undefined }, "tab-b", (value) => applied.push(value)), false);
  assert.deepEqual(applied, [update]);
});
