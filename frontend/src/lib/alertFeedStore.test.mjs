import assert from "node:assert/strict";
import test from "node:test";
import { alertWebSocketUrl, createAlertFeedStore } from "./alertFeedStore.mjs";
import { showDesktopAlertOnce } from "./desktopNotifications.mjs";

class FakeTimers {
  nextId = 1;
  now = 0;
  jobs = new Map();

  schedule = (callback, delay) => {
    const id = this.nextId++;
    this.jobs.set(id, { callback, at: this.now + delay });
    return id;
  };

  cancel = (id) => this.jobs.delete(id);

  advance(milliseconds) {
    this.now += milliseconds;
    while (true) {
      const next = [...this.jobs.entries()]
        .filter(([, job]) => job.at <= this.now)
        .sort((left, right) => left[1].at - right[1].at)[0];
      if (!next) return;
      this.jobs.delete(next[0]);
      next[1].callback();
    }
  }
}

class FakeWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.closed = false;
    FakeWebSocket.instances.push(this);
  }

  open() { this.onopen?.(); }
  send(value) { this.onmessage?.({ data: JSON.stringify(value) }); }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.onclose?.();
  }
}

function newStore({ notify } = {}) {
  FakeWebSocket.instances = [];
  const timers = new FakeTimers();
  const notifications = [];
  const store = createAlertFeedStore({
    WebSocketAPI: FakeWebSocket,
    getWebSocketUrl: () => "wss://api.example.test/ws/alerts",
    schedule: timers.schedule,
    cancelSchedule: timers.cancel,
    notify: notify ?? ((event) => notifications.push(event.event_id)),
  });
  return { store, timers, notifications };
}

class FakeLockManager {
  active = new Set();

  async request(name, _options, callback) {
    if (this.active.has(name)) return callback(null);
    this.active.add(name);
    try { return await callback({ name }); }
    finally { this.active.delete(name); }
  }
}

class FakeNotification {
  static permission = "granted";
  static created = [];

  constructor(title, options) {
    this.title = title;
    this.options = options;
    this.close = () => {};
    FakeNotification.created.push(this);
  }
}

function event(id, type = "entry") {
  return {
    event_id: id,
    event_type: type,
    timestamp: "2026-11-13T10:00:00Z",
    vehicle: { vehicle_id: "veh-1", vehicle_number: "TRUCK-1", driver_name: "Ada" },
    geofence: { geofence_id: "geo-1", geofence_name: "Depot", category: "restricted_zone" },
    location: { latitude: 10, longitude: 20 },
  };
}

test("WebSocket URL follows the API base scheme", () => {
  assert.equal(alertWebSocketUrl("https://api.example.test"), "wss://api.example.test/ws/alerts");
  assert.equal(alertWebSocketUrl("http://localhost:8080"), "ws://localhost:8080/ws/alerts");
});

test("StrictMode-style unsubscribe and resubscribe reuses one active socket", () => {
  const { store, timers } = newStore();
  const firstUnsubscribe = store.subscribe(() => {});
  const socket = FakeWebSocket.instances[0];
  firstUnsubscribe();

  const secondUnsubscribe = store.subscribe(() => {});
  timers.advance(0);

  assert.equal(FakeWebSocket.instances.length, 1);
  assert.equal(socket.closed, false);
  secondUnsubscribe();
  timers.advance(0);
  assert.equal(socket.closed, true);
  assert.equal(store.getSnapshot().connectionState, "disconnected");
});

test("socket reconnects with exponential backoff and closes when the application unsubscribes", () => {
  const { store, timers } = newStore();
  const unsubscribe = store.subscribe(() => {});
  const first = FakeWebSocket.instances[0];
  first.open();
  first.close();

  assert.equal(store.getSnapshot().connectionState, "disconnected");
  assert.equal(store.getSnapshot().retryDelay, 1000);
  timers.advance(999);
  assert.equal(FakeWebSocket.instances.length, 1);
  timers.advance(1);
  assert.equal(FakeWebSocket.instances.length, 2);
  assert.equal(store.getSnapshot().connectionState, "reconnecting");
  FakeWebSocket.instances[1].close();
  assert.equal(store.getSnapshot().retryDelay, 2000);
  timers.advance(1999);
  assert.equal(FakeWebSocket.instances.length, 2);
  timers.advance(1);
  assert.equal(FakeWebSocket.instances.length, 3);
  FakeWebSocket.instances[2].open();
  assert.equal(store.getSnapshot().connectionState, "connected");

  unsubscribe();
  timers.advance(0);
  assert.equal(FakeWebSocket.instances[2].closed, true);
});

test("one live event updates feed and toast and triggers one desktop notification", () => {
  const { store, notifications } = newStore();
  const unsubscribe = store.subscribe(() => {});
  const socket = FakeWebSocket.instances[0];
  socket.send(event("evt-1"));
  socket.send(event("evt-1"));

  const snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.recentAlerts.map((item) => item.event_id), ["evt-1"]);
  assert.deepEqual(snapshot.toastAlerts.map((toast) => toast.id), ["evt-1"]);
  assert.equal(snapshot.unreadCount, 1);
  assert.deepEqual(notifications, ["evt-1"]);

  store.markRead();
  assert.equal(store.getSnapshot().unreadCount, 0);
  unsubscribe();
});

test("the initiating tab keeps the event in its feed but suppresses its toast and desktop notification", () => {
  const { store, notifications } = newStore();
  const unsubscribe = store.subscribe(() => {});
  const location = event("evt-source");
  const mutationId = store.recordPendingLocationUpdate({
    vehicleId: location.vehicle.vehicle_id,
    latitude: location.location.latitude,
    longitude: location.location.longitude,
    timestamp: location.timestamp,
  });

  FakeWebSocket.instances[0].send(location);

  assert.ok(mutationId);
  assert.deepEqual(store.getSnapshot().recentAlerts.map((item) => item.event_id), ["evt-source"]);
  assert.deepEqual(store.getSnapshot().toastAlerts, []);
  assert.deepEqual(notifications, []);
  unsubscribe();
});

test("two non-originating tabs both get the feed and toast while one wins the desktop notification lock", async () => {
  FakeNotification.created = [];
  const locks = new FakeLockManager();
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const notify = (alert) => showDesktopAlertOnce(alert, {
    enabled: true,
    NotificationAPI: FakeNotification,
    locks,
    storage,
    random: () => 0.25,
    schedule: () => null,
  });
  const firstTab = newStore({ notify });
  const secondTab = newStore({ notify });
  const firstUnsubscribe = firstTab.store.subscribe(() => {});
  const firstSocket = FakeWebSocket.instances[0];
  const secondUnsubscribe = secondTab.store.subscribe(() => {});
  const secondSocket = FakeWebSocket.instances[1];
  const alert = event("evt-two-tabs");

  firstSocket.send(alert);
  secondSocket.send(alert);
  await new Promise((resolve) => setTimeout(resolve, 0));

  for (const tab of [firstTab, secondTab]) {
    assert.deepEqual(tab.store.getSnapshot().recentAlerts.map((item) => item.event_id), [alert.event_id]);
    assert.deepEqual(tab.store.getSnapshot().toastAlerts.map((item) => item.id), [alert.event_id]);
  }
  assert.notEqual(firstSocket, secondSocket);
  assert.equal(FakeNotification.created.length, 1);

  firstUnsubscribe();
  secondUnsubscribe();
});

test("an event from another tab is treated as non-originating in this tab", () => {
  const tab = newStore();
  const unsubscribe = tab.store.subscribe(() => {});
  FakeWebSocket.instances[0].send(event("evt-other-source"));

  assert.equal(tab.store.getSnapshot().recentAlerts.length, 1);
  assert.deepEqual(tab.store.getSnapshot().toastAlerts.map((item) => item.id), ["evt-other-source"]);
  assert.deepEqual(tab.notifications, ["evt-other-source"]);
  unsubscribe();
});

test("multiple geofence events from one update stay in the source feed without source-tab notifications", () => {
  const sourceTab = newStore();
  const sourceUnsubscribe = sourceTab.store.subscribe(() => {});
  const sourceSocket = FakeWebSocket.instances[0];
  const receivingTab = newStore();
  const receivingUnsubscribe = receivingTab.store.subscribe(() => {});
  const receivingSocket = FakeWebSocket.instances[0];
  const firstEvent = event("evt-multi-entry");
  const exitEvent = {
    ...firstEvent,
    event_id: "evt-multi-exit",
    event_type: "exit",
    geofence: { geofence_id: "geo-2", geofence_name: "Other zone", category: "delivery_zone" },
  };
  sourceTab.store.recordPendingLocationUpdate({
    vehicleId: firstEvent.vehicle.vehicle_id,
    latitude: firstEvent.location.latitude,
    longitude: firstEvent.location.longitude,
    timestamp: firstEvent.timestamp,
  });
  sourceSocket.send(firstEvent);
  sourceSocket.send(exitEvent);
  receivingSocket.send(firstEvent);
  receivingSocket.send(exitEvent);

  assert.deepEqual(sourceTab.store.getSnapshot().recentAlerts.map((item) => item.event_id), ["evt-multi-exit", "evt-multi-entry"]);
  assert.deepEqual(sourceTab.store.getSnapshot().toastAlerts, []);
  assert.deepEqual(sourceTab.notifications, []);
  assert.deepEqual(receivingTab.store.getSnapshot().recentAlerts.map((item) => item.event_id), ["evt-multi-exit", "evt-multi-entry"]);
  assert.deepEqual(receivingTab.store.getSnapshot().toastAlerts.map((item) => item.id), ["evt-multi-entry", "evt-multi-exit"]);
  assert.deepEqual(receivingTab.notifications, ["evt-multi-entry", "evt-multi-exit"]);
  sourceUnsubscribe();
  receivingUnsubscribe();
});

test("concurrent updates for different vehicles are correlated to their own source tab", () => {
  const { store, notifications } = newStore();
  const unsubscribe = store.subscribe(() => {});
  const vehicleOne = event("evt-vehicle-one");
  const vehicleTwo = {
    ...event("evt-vehicle-two"),
    vehicle: { vehicle_id: "veh-2", vehicle_number: "TRUCK-2", driver_name: "Grace" },
    location: { latitude: -10, longitude: -20 },
  };
  const mutationIds = [vehicleOne, vehicleTwo].map((alert) => store.recordPendingLocationUpdate({
      vehicleId: alert.vehicle.vehicle_id,
      latitude: alert.location.latitude,
      longitude: alert.location.longitude,
      timestamp: alert.timestamp,
    }));
  const socket = FakeWebSocket.instances[0];
  socket.send(vehicleTwo);
  socket.send(vehicleOne);

  assert.deepEqual(store.getSnapshot().recentAlerts.map((item) => item.event_id), ["evt-vehicle-one", "evt-vehicle-two"]);
  assert.deepEqual(store.getSnapshot().toastAlerts, []);
  assert.deepEqual(notifications, []);
  assert.notEqual(mutationIds[0], mutationIds[1]);
  unsubscribe();
});

test("ambiguous origin contexts do not suppress a potentially unrelated alert", () => {
  const { store, notifications } = newStore();
  const unsubscribe = store.subscribe(() => {});
  const alert = event("evt-ambiguous-origin");
  const context = {
    vehicleId: alert.vehicle.vehicle_id,
    latitude: alert.location.latitude,
    longitude: alert.location.longitude,
    timestamp: alert.timestamp,
  };
  store.recordPendingLocationUpdate(context);
  store.recordPendingLocationUpdate(context);
  FakeWebSocket.instances[0].send(alert);

  assert.equal(store.getSnapshot().recentAlerts.length, 1);
  assert.deepEqual(store.getSnapshot().toastAlerts.map((item) => item.id), [alert.event_id]);
  assert.deepEqual(notifications, [alert.event_id]);
  unsubscribe();
});

test("expired unmatched mutation contexts do not suppress later alerts", () => {
  const { store, timers, notifications } = newStore();
  const unsubscribe = store.subscribe(() => {});
  store.recordPendingLocationUpdate({
    vehicleId: "veh-1",
    latitude: 10,
    longitude: 20,
    timestamp: event("evt-expired").timestamp,
  });
  timers.advance(30_001);
  FakeWebSocket.instances[0].send(event("evt-expired"));

  assert.equal(store.getSnapshot().recentAlerts.length, 1);
  assert.deepEqual(store.getSnapshot().toastAlerts.map((item) => item.id), ["evt-expired"]);
  assert.deepEqual(notifications, ["evt-expired"]);
  unsubscribe();
});

test("each tab owns an independent WebSocket and deduplicates its own delivery", () => {
  const firstTab = newStore();
  const firstUnsubscribe = firstTab.store.subscribe(() => {});
  const firstSocket = FakeWebSocket.instances[0];
  const secondTab = newStore();
  const secondUnsubscribe = secondTab.store.subscribe(() => {});
  const secondSocket = FakeWebSocket.instances[0];
  const alert = event("evt-independent-sockets");

  firstSocket.send(alert);
  firstSocket.send(alert);
  secondSocket.send(alert);
  secondSocket.send(alert);

  assert.notEqual(firstSocket, secondSocket);
  for (const tab of [firstTab, secondTab]) {
    assert.deepEqual(tab.store.getSnapshot().recentAlerts.map((item) => item.event_id), [alert.event_id]);
    assert.deepEqual(tab.store.getSnapshot().toastAlerts.map((item) => item.id), [alert.event_id]);
    assert.deepEqual(tab.notifications, [alert.event_id]);
  }
  firstUnsubscribe();
  secondUnsubscribe();
});

test("invalid messages are ignored and the in-memory feed remains bounded", () => {
  const { store, timers } = newStore();
  const unsubscribe = store.subscribe(() => {});
  const socket = FakeWebSocket.instances[0];
  socket.onmessage({ data: "not-json" });
  assert.match(store.getSnapshot().messageWarning, /unreadable/);
  for (let index = 0; index < 55; index += 1) socket.send(event(`evt-${index}`));
  assert.equal(store.getSnapshot().recentAlerts.length, 50);
  assert.equal(store.getSnapshot().recentAlerts[0].event_id, "evt-54");
  assert.equal(store.getSnapshot().toastAlerts.length, 55);
  unsubscribe();
  timers.advance(0);
});
