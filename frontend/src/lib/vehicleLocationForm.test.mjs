import assert from "node:assert/strict";
import test from "node:test";
import { isFutureLocationTimestamp, resetLocationFormOnVehicleSwitch } from "./vehicleLocationForm.mjs";

test("switching vehicles after a map proposal clears coordinates and old status", () => {
  const vehicleAForm = {
    latitude: "37.7749", longitude: "-122.4194",
    proposedLocation: { vehicleId: "vehicle-a", point: [37.7749, -122.4194] },
    locationUpdate: { vehicle_id: "vehicle-a" }, locationError: "old error",
  };
  assert.ok(vehicleAForm.proposedLocation);
  const reset = resetLocationFormOnVehicleSwitch("vehicle-a", "vehicle-b", "2026-11-13T10:30");
  assert.deepEqual(reset, { latitude: "", longitude: "", timestamp: "2026-11-13T10:30", proposedLocation: null, locationUpdate: null, locationError: "" });
});

test("choosing the already selected vehicle does not discard its proposal", () => {
  assert.equal(resetLocationFormOnVehicleSwitch("vehicle-a", "vehicle-a"), null);
});

test("location timestamps allow current and past values but reject future values", () => {
  const now = Date.parse("2026-11-13T10:30:00Z");
  assert.equal(isFutureLocationTimestamp("2026-11-13T10:30:00Z", now), false);
  assert.equal(isFutureLocationTimestamp("2026-11-13T10:29:00Z", now), false);
  assert.equal(isFutureLocationTimestamp("2026-11-13T10:31:00Z", now), true);
  assert.equal(isFutureLocationTimestamp("not-a-date", now), false);
});
