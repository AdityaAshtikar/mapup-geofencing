import assert from "node:assert/strict";
import test from "node:test";
import { enqueueAlertToast, removeAlertToast } from "./toastQueue.mjs";

const alert = (event_id, event_type) => ({
  event_id, event_type, timestamp: "2026-11-12T10:15:37Z",
  vehicle: { vehicle_id: "veh-1", vehicle_number: "TRK-1", driver_name: "Driver" },
  geofence: { geofence_id: "geo-1", geofence_name: "North Zone", category: "delivery_zone" },
  location: { latitude: 1, longitude: 2 },
});

test("near-simultaneous exit and entry events remain independently visible", () => {
  let toasts = [];
  toasts = enqueueAlertToast(toasts, alert("event-exit", "exit"));
  toasts = enqueueAlertToast(toasts, alert("event-entry", "entry"));
  assert.equal(toasts.length, 2);
  assert.deepEqual(toasts.map(({ id, event }) => [id, event.event_type]), [
    ["event-exit", "exit"],
    ["event-entry", "entry"],
  ]);
});

test("duplicate IDs do not create duplicate toast cards and dismissal is per ID", () => {
  let toasts = enqueueAlertToast([], alert("event-exit", "exit"));
  toasts = enqueueAlertToast(toasts, alert("event-entry", "entry"));
  toasts = enqueueAlertToast(toasts, alert("event-exit", "exit"));
  assert.equal(toasts.length, 2);
  toasts = removeAlertToast(toasts, "event-exit");
  assert.deepEqual(toasts.map(({ id }) => id), ["event-entry"]);
});
