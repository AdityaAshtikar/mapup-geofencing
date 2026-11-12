import assert from "node:assert/strict";
import test from "node:test";
import {
  DESKTOP_NOTIFICATIONS_KEY,
  notificationSupport,
  rememberLiveEvent,
  savedNotificationPreference,
  saveNotificationPreference,
  showDesktopAlert,
} from "./desktopNotifications.mjs";

const event = {
  event_id: "evt-1", event_type: "entry", timestamp: "2026-11-12T10:00:00Z",
  vehicle: { vehicle_id: "veh-1", vehicle_number: "TRK-1", driver_name: "Driver" },
  geofence: { geofence_id: "geo-1", geofence_name: "North Zone", category: "delivery_zone" },
  location: { latitude: 1, longitude: 2 },
};

test("preference persists and safely defaults off", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(savedNotificationPreference(storage), false);
  saveNotificationPreference(true, storage);
  assert.equal(values.get(DESKTOP_NOTIFICATIONS_KEY), "true");
  assert.equal(savedNotificationPreference(storage), true);
  saveNotificationPreference(false, storage);
  assert.equal(savedNotificationPreference(storage), false);
});

test("unsupported browsers are detected and ignored", () => {
  assert.equal(notificationSupport({}), false);
  assert.equal(showDesktopAlert(event, { enabled: true, NotificationAPI: undefined }), null);
});

test("notifications require both enabled preference and granted permission", () => {
  class FakeNotification { static permission = "granted"; constructor(title, options) { this.title = title; this.options = options; } close() {} }
  assert.equal(showDesktopAlert(event, { enabled: false, NotificationAPI: FakeNotification }), null);
  FakeNotification.permission = "denied";
  assert.equal(showDesktopAlert(event, { enabled: true, NotificationAPI: FakeNotification }), null);
});

test("creates distinct entry/exit notifications and focuses the dashboard on click", () => {
  const created = [];
  class FakeNotification { static permission = "granted"; constructor(title, options) { this.title = title; this.options = options; this.close = () => { this.closed = true; }; created.push(this); } }
  let focused = 0;
  const notification = showDesktopAlert(event, { enabled: true, NotificationAPI: FakeNotification, onFocus: () => focused++ });
  assert.equal(notification.title, "Geofence entry");
  assert.match(notification.options.body, /ENTRY.*TRK-1.*North Zone/);
  assert.equal(notification.options.tag, event.event_id);
  notification.onclick();
  assert.equal(focused, 1);
  assert.equal(notification.onclick, null);
  assert.equal(notification.closed, true);
  const exit = showDesktopAlert({ ...event, event_type: "exit" }, { enabled: true, NotificationAPI: FakeNotification });
  assert.equal(exit.title, "Geofence exit");
});

test("live event IDs are deduplicated", () => {
  const seen = new Set();
  assert.equal(rememberLiveEvent(seen, event.event_id), true);
  assert.equal(rememberLiveEvent(seen, event.event_id), false);
});
