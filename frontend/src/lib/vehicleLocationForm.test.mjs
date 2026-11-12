import assert from "node:assert/strict";
import test from "node:test";
import {
  createLocationUpdateRequest,
  resetLocationFormOnVehicleSwitch,
} from "./vehicleLocationForm.mjs";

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

test("location request captures the submit-time UTC timestamp and selected vehicle coordinates", () => {
  const timestampAtRender = "2026-11-13T10:30:00.000Z";
  const submittedAt = new Date("2026-11-13T10:32:15.000Z");
  const request = createLocationUpdateRequest("vehicle-b", 37.7749, -122.4194, submittedAt);

  assert.deepEqual(request, {
    vehicle_id: "vehicle-b",
    latitude: 37.7749,
    longitude: -122.4194,
    timestamp: "2026-11-13T10:32:15.000Z",
  });
  assert.notEqual(request.timestamp, timestampAtRender);
});

test("location request default timestamp is generated when the submit helper is called", () => {
  const timestampAtRender = new Date(Date.now() - 5_000).toISOString();
  const beforeSubmit = Date.now();
  const request = createLocationUpdateRequest("vehicle-a", 1, 2);
  const afterSubmit = Date.now();
  const submittedTime = Date.parse(request.timestamp);

  assert.match(request.timestamp, /Z$/);
  assert.ok(submittedTime >= beforeSubmit && submittedTime <= afterSubmit);
  assert.notEqual(request.timestamp, timestampAtRender);
});
