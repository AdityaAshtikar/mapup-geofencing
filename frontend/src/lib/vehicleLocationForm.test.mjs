import assert from "node:assert/strict";
import test from "node:test";
import { resetLocationFormOnVehicleSwitch } from "./vehicleLocationForm.mjs";

test("switching vehicles after a map proposal clears coordinates and old status", () => {
  const vehicleAForm = {
    latitude: "37.7749", longitude: "-122.4194",
    proposedLocation: { vehicleId: "vehicle-a", point: [37.7749, -122.4194] },
    locationUpdate: { vehicle_id: "vehicle-a" }, locationError: "old error",
  };
  assert.ok(vehicleAForm.proposedLocation);
  const reset = resetLocationFormOnVehicleSwitch("vehicle-a", "vehicle-b");
  assert.deepEqual(reset, { latitude: "", longitude: "", proposedLocation: null, locationUpdate: null, locationError: "" });
});

test("choosing the already selected vehicle does not discard its proposal", () => {
  assert.equal(resetLocationFormOnVehicleSwitch("vehicle-a", "vehicle-a"), null);
});
