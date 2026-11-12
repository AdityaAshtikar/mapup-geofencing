import assert from "node:assert/strict";
import test from "node:test";
import { handleVehicleLocationSyncMessage } from "./vehicleLocationSync.mjs";

test("originating tab ignores its own broadcast and performs one local invalidation", () => {
  const invalidated = [];
  const invalidate = (vehicleId) => invalidated.push(vehicleId);
  const ownMessage = { type: "vehicle-location-updated", vehicleId: "vehicle-a", sourceId: "tab-a" };

  assert.equal(handleVehicleLocationSyncMessage(ownMessage, "tab-a", invalidate), false);
  invalidate("vehicle-a"); // The mutation's explicit onSuccess invalidation.
  assert.deepEqual(invalidated, ["vehicle-a"]);
});

test("another tab invalidates the matching vehicle once and ignores other messages", () => {
  const invalidated = [];
  const invalidate = (vehicleId) => invalidated.push(vehicleId);
  const otherTabMessage = { type: "vehicle-location-updated", vehicleId: "vehicle-b", sourceId: "tab-a" };

  assert.equal(handleVehicleLocationSyncMessage(otherTabMessage, "tab-b", invalidate), true);
  assert.equal(handleVehicleLocationSyncMessage({ type: "other-event", vehicleId: "vehicle-c", sourceId: "tab-a" }, "tab-b", invalidate), false);
  assert.equal(handleVehicleLocationSyncMessage({ type: "vehicle-location-updated", vehicleId: "", sourceId: "tab-a" }, "tab-b", invalidate), false);
  assert.deepEqual(invalidated, ["vehicle-b"]);
});
