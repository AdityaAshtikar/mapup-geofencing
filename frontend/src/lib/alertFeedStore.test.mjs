import assert from "node:assert/strict";
import test from "node:test";
import { alertWebSocketUrl, createAlertFeedStore } from "./alertFeedStore.mjs";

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

function newStore() {
  FakeWebSocket.instances = [];
  const timers = new FakeTimers();
  const notifications = [];
  const store = createAlertFeedStore({
    WebSocketAPI: FakeWebSocket,
    getWebSocketUrl: () => "wss://api.example.test/ws/alerts",
    schedule: timers.schedule,
    cancelSchedule: timers.cancel,
    notify: (event) => notifications.push(event.event_id),
  });
  return { store, timers, notifications };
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
