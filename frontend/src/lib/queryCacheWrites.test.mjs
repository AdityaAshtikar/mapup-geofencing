import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  updateAlertCaches,
  updateGeofenceCaches,
  updateVehicleListCache,
  updateVehicleLocationCache,
} from "./queryCacheWrites.mjs";

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

test("vehicle registration updates the vehicle list cache from the canonical POST response", async () => {
  const client = makeQueryClient();
  client.setQueryData(["vehicles"], { vehicles: [], time_ns: "old" });
  const created = {
    id: "vehicle-a", vehicle_number: "TRUCK-A", driver_name: "Ada", vehicle_type: "truck",
    phone: "555", status: "active", created_at: "2026-11-13T10:00:00Z", time_ns: "post-time",
  };

  await updateVehicleListCache(client, created);

  const cached = client.getQueryData(["vehicles"]);
  assert.deepEqual(cached.vehicles[0], {
    id: "vehicle-a", vehicle_number: "TRUCK-A", driver_name: "Ada", vehicle_type: "truck",
    phone: "555", status: "active", created_at: "2026-11-13T10:00:00Z",
  });
  assert.equal(cached.time_ns, "post-time");
  client.clear();
});

test("vehicle registration does not leave an unloaded list stale after cancelling its in-flight GET", async () => {
  const client = makeQueryClient();
  const created = {
    id: "vehicle-a", vehicle_number: "TRUCK-A", driver_name: "Ada", vehicle_type: "truck",
    phone: "555", status: "active", created_at: "2026-11-13T10:00:00Z", time_ns: "post-time",
  };
  let calls = 0;
  let finishStaleRead;
  const observer = new QueryObserver(client, {
    queryKey: ["vehicles"],
    queryFn: () => {
      calls += 1;
      if (calls === 1) return new Promise((resolve) => { finishStaleRead = resolve; });
      return Promise.resolve({ vehicles: [{ id: "vehicle-old", vehicle_number: "OLD" }, created], time_ns: "fresh-get" });
    },
  });
  const unsubscribe = observer.subscribe(() => {});
  await new Promise((resolve) => setImmediate(resolve));

  await updateVehicleListCache(client, created);
  finishStaleRead({ vehicles: [], time_ns: "stale-get" });

  assert.equal(calls, 2);
  assert.deepEqual(client.getQueryData(["vehicles"]).vehicles.map((vehicle) => vehicle.id).sort(), ["vehicle-a", "vehicle-old"]);
  unsubscribe();
  client.clear();
});

test("geofence creation updates only matching category caches", async () => {
  const client = makeQueryClient();
  client.setQueryData(["geofences", ""], { geofences: [], time_ns: "all-old" });
  client.setQueryData(["geofences", "delivery_zone"], { geofences: [], time_ns: "delivery-old" });
  const restrictedCache = { geofences: [], time_ns: "restricted-old" };
  client.setQueryData(["geofences", "restricted_zone"], restrictedCache);
  const created = {
    id: "geo-a", name: "Depot", description: "Main depot", coordinates: [[1, 2], [1, 3], [2, 3], [1, 2]],
    category: "delivery_zone", created_at: "2026-11-13T10:00:00Z", status: "active", time_ns: "post-time",
  };

  await updateGeofenceCaches(client, created);

  assert.equal(client.getQueryData(["geofences", ""]).geofences[0].id, "geo-a");
  assert.equal(client.getQueryData(["geofences", "delivery_zone"]).geofences[0].id, "geo-a");
  assert.strictEqual(client.getQueryData(["geofences", "restricted_zone"]), restrictedCache);
  client.clear();
});

test("alert configuration updates only matching geofence and vehicle filters", async () => {
  const client = makeQueryClient();
  const keys = [
    ["alerts", "", ""],
    ["alerts", "geo-a", "vehicle-a"],
    ["alerts", "geo-a", "vehicle-b"],
    ["alerts", "geo-b", "vehicle-a"],
  ];
  for (const key of keys) client.setQueryData(key, { alerts: [], time_ns: "old" });
  const created = {
    alert_id: "alert-a", geofence_id: "geo-a", geofence_name: "Depot", vehicle_id: "vehicle-a",
    vehicle_number: "TRUCK-A", event_type: "entry", status: "active", created_at: "2026-11-13T10:00:00Z", time_ns: "post-time",
  };

  await updateAlertCaches(client, created);

  assert.equal(client.getQueryData(keys[0]).alerts[0].alert_id, "alert-a");
  assert.equal(client.getQueryData(keys[1]).alerts[0].alert_id, "alert-a");
  assert.deepEqual(client.getQueryData(keys[2]).alerts, []);
  assert.deepEqual(client.getQueryData(keys[3]).alerts, []);

  const allVehicleRule = { ...created, alert_id: "alert-all", vehicle_id: null, vehicle_number: null };
  await updateAlertCaches(client, allVehicleRule);
  assert.equal(client.getQueryData(keys[2]).alerts[0].alert_id, "alert-all");
  client.clear();
});

test("canonical location updates only its vehicle cache and refuses an older response", async () => {
  const client = makeQueryClient();
  const firstVehicle = { vehicle_id: "vehicle-a", vehicle_number: "TRUCK-A", current_location: { latitude: 1, longitude: 2, timestamp: "2026-11-13T10:00:00Z" }, current_geofences: [], time_ns: "1" };
  const secondVehicle = { vehicle_id: "vehicle-b", vehicle_number: "TRUCK-B", current_location: { latitude: 3, longitude: 4, timestamp: "2026-11-13T10:00:00Z" }, current_geofences: [], time_ns: "2" };
  client.setQueryData(["vehicle-location", "vehicle-a"], firstVehicle);
  client.setQueryData(["vehicle-location", "vehicle-b"], secondVehicle);
  const canonicalResult = {
    vehicle_id: "vehicle-b", location_updated: true,
    current_location: { latitude: 5, longitude: 6, timestamp: "2026-11-13T10:02:00Z" },
    current_geofences: [{ geofence_id: "geo-a", geofence_name: "Depot", status: "inside", category: "restricted_zone" }],
    time_ns: "3",
  };

  await updateVehicleLocationCache(client, canonicalResult, [{ id: "vehicle-b", vehicle_number: "TRUCK-B" }], [
    { id: "geo-a", name: "Depot", category: "delivery_zone" },
  ]);
  assert.strictEqual(client.getQueryData(["vehicle-location", "vehicle-a"]), firstVehicle);
  assert.deepEqual(client.getQueryData(["vehicle-location", "vehicle-b"]).current_location, canonicalResult.current_location);
  assert.equal(client.getQueryData(["vehicle-location", "vehicle-b"]).current_geofences[0].category, "restricted_zone");

  await updateVehicleLocationCache(client, { ...canonicalResult, current_location: { latitude: 9, longitude: 9, timestamp: "2026-11-13T10:01:00Z" } }, [], []);
  assert.deepEqual(client.getQueryData(["vehicle-location", "vehicle-b"]).current_location, canonicalResult.current_location);
  client.clear();
});

test("location POST cache write cancels an in-flight GET before applying canonical data", async () => {
  const client = makeQueryClient();
  const key = ["vehicle-location", "vehicle-a"];
  client.setQueryData(key, {
    vehicle_id: "vehicle-a", vehicle_number: "TRUCK-A",
    current_location: { latitude: 1, longitude: 1, timestamp: "2026-11-13T10:00:00Z" },
    current_geofences: [], time_ns: "old",
  });

  let finishRequest;
  const { QueryObserver } = await import("@tanstack/react-query");
  const observer = new QueryObserver(client, {
    queryKey: key,
    queryFn: () => new Promise((resolve) => { finishRequest = resolve; }),
  });
  const unsubscribe = observer.subscribe(() => {});
  const oldFetch = observer.refetch();
  await new Promise((resolve) => setImmediate(resolve));

  const canonicalResult = {
    vehicle_id: "vehicle-a", location_updated: true,
    current_location: { latitude: 2, longitude: 3, timestamp: "2026-11-13T10:01:00Z" },
    current_geofences: [], time_ns: "post",
  };
  await updateVehicleLocationCache(client, canonicalResult, [], []);
  finishRequest({
    vehicle_id: "vehicle-a", vehicle_number: "TRUCK-A",
    current_location: { latitude: 0, longitude: 0, timestamp: "2026-11-13T09:00:00Z" },
    current_geofences: [], time_ns: "stale-get",
  });
  await oldFetch;

  assert.deepEqual(client.getQueryData(key).current_location, canonicalResult.current_location);
  assert.equal(client.getQueryData(key).time_ns, "post");
  unsubscribe();
  client.clear();
});
