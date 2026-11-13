import { rememberLiveEvent, savedNotificationPreference, showDesktopAlertOnce } from "./desktopNotifications.mjs";
import { createLocationAlertOriginTracker } from "./locationAlertOrigins.mjs";
import { enqueueAlertToast, removeAlertToast } from "./toastQueue.mjs";

const MAX_LIVE_EVENTS = 50;
const TOAST_LIFETIME_MS = 7_000;
const initialSnapshot = Object.freeze({
  connectionState: "disconnected",
  retryDelay: null,
  recentAlerts: [],
  toastAlerts: [],
  unreadCount: 0,
  messageWarning: "",
});

const categoryNames = new Set(["delivery_zone", "restricted_zone", "toll_zone", "customer_area"]);

export function alertWebSocketUrl(apiBaseUrl) {
  const url = new URL(`${apiBaseUrl}/ws/alerts`);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

export function isAlertEvent(value) {
  if (!value || typeof value !== "object") return false;
  const { vehicle, geofence, location } = value;
  if (!vehicle || typeof vehicle !== "object" || !geofence || typeof geofence !== "object" || !location || typeof location !== "object") {
    return false;
  }
  return typeof value.event_id === "string"
    && value.event_id.length > 0
    && (value.event_type === "entry" || value.event_type === "exit")
    && typeof value.timestamp === "string"
    && !Number.isNaN(Date.parse(value.timestamp))
    && typeof vehicle.vehicle_id === "string"
    && typeof vehicle.vehicle_number === "string"
    && typeof vehicle.driver_name === "string"
    && typeof geofence.geofence_id === "string"
    && typeof geofence.geofence_name === "string"
    && categoryNames.has(geofence.category)
    && typeof location.latitude === "number"
    && Number.isFinite(location.latitude)
    && location.latitude >= -90
    && location.latitude <= 90
    && typeof location.longitude === "number"
    && Number.isFinite(location.longitude)
    && location.longitude >= -180
    && location.longitude <= 180;
}

export function createAlertFeedStore({
  WebSocketAPI = globalThis.WebSocket,
  getWebSocketUrl,
  schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
  cancelSchedule = (timer) => globalThis.clearTimeout(timer),
  now = () => Date.now(),
  notify = (event) => showDesktopAlertOnce(event, { enabled: savedNotificationPreference() }),
} = {}) {
  let snapshot = initialSnapshot;
  let socket = null;
  let reconnectTimer = null;
  let releaseTimer = null;
  let reconnectAttempts = 0;
  let releaseGeneration = 0;
  const listeners = new Set();
  const seenEventIds = new Set();
  const toastTimers = new Map();
  const locationOrigins = createLocationAlertOriginTracker({ now, schedule, cancelSchedule });

  function publish(patch) {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  }

  function dismissToast(eventId) {
    const timer = toastTimers.get(eventId);
    if (timer !== undefined) cancelSchedule(timer);
    toastTimers.delete(eventId);
    publish({ toastAlerts: removeAlertToast(snapshot.toastAlerts, eventId) });
  }

  function receiveMessage(rawData) {
    let payload;
    try {
      payload = JSON.parse(String(rawData));
    } catch {
      publish({ messageWarning: "An unreadable real-time message was ignored." });
      return;
    }
    if (!isAlertEvent(payload)) {
      publish({ messageWarning: "A real-time message did not match the alert format and was ignored." });
      return;
    }
    if (!rememberLiveEvent(seenEventIds, payload.event_id)) return;

    const originatingTab = locationOrigins.isOriginatingEvent(payload);
    let toastAlerts = snapshot.toastAlerts;
    if (!originatingTab) {
      toastAlerts = enqueueAlertToast(snapshot.toastAlerts, payload);
      const timer = schedule(() => {
        toastTimers.delete(payload.event_id);
        publish({ toastAlerts: removeAlertToast(snapshot.toastAlerts, payload.event_id) });
      }, TOAST_LIFETIME_MS);
      toastTimers.set(payload.event_id, timer);
    }
    publish({
      messageWarning: "",
      recentAlerts: [payload, ...snapshot.recentAlerts].slice(0, MAX_LIVE_EVENTS),
      toastAlerts,
      unreadCount: snapshot.unreadCount + 1,
    });
    if (!originatingTab) {
      try {
        Promise.resolve(notify(payload)).catch(() => {
          // Browser notification failures must not interrupt the in-app feed.
        });
      } catch {
        // Browser notification failures must not interrupt the in-app feed.
      }
    }
  }

  function scheduleReconnect() {
    if (listeners.size === 0) return;
    reconnectAttempts += 1;
    const delay = Math.min(1_000 * (2 ** Math.min(reconnectAttempts - 1, 5)), 30_000);
    publish({ connectionState: "disconnected", retryDelay: delay });
    reconnectTimer = schedule(() => {
      reconnectTimer = null;
      if (listeners.size === 0) return;
      publish({ connectionState: "reconnecting", retryDelay: null });
      connect();
    }, delay);
  }

  function connect() {
    if (listeners.size === 0 || socket || reconnectTimer !== null) return;
    if (typeof WebSocketAPI !== "function" || typeof getWebSocketUrl !== "function") {
      publish({ connectionState: "disconnected", retryDelay: null });
      return;
    }

    publish({ connectionState: reconnectAttempts === 0 ? "connecting" : "reconnecting", retryDelay: null });
    try {
      const currentSocket = new WebSocketAPI(getWebSocketUrl());
      socket = currentSocket;
      currentSocket.onopen = () => {
        if (socket !== currentSocket) return;
        reconnectAttempts = 0;
        publish({ connectionState: "connected", retryDelay: null });
      };
      currentSocket.onmessage = (message) => {
        if (socket === currentSocket) receiveMessage(message.data);
      };
      currentSocket.onerror = () => currentSocket.close();
      currentSocket.onclose = () => {
        if (socket !== currentSocket) return;
        socket = null;
        scheduleReconnect();
      };
    } catch {
      scheduleReconnect();
    }
  }

  function stop() {
    if (releaseTimer !== null) {
      cancelSchedule(releaseTimer);
      releaseTimer = null;
    }
    if (reconnectTimer !== null) {
      cancelSchedule(reconnectTimer);
      reconnectTimer = null;
    }
    if (socket) {
      const closingSocket = socket;
      socket = null;
      closingSocket.onopen = null;
      closingSocket.onmessage = null;
      closingSocket.onerror = null;
      closingSocket.onclose = null;
      closingSocket.close(1000, "Alert feed stopped");
    }
    for (const timer of toastTimers.values()) cancelSchedule(timer);
    toastTimers.clear();
    locationOrigins.clear();
    reconnectAttempts = 0;
    publish({ connectionState: "disconnected", retryDelay: null, toastAlerts: [] });
  }

  function subscribe(listener) {
    if (releaseTimer !== null) {
      cancelSchedule(releaseTimer);
      releaseTimer = null;
    }
    releaseGeneration += 1;
    listeners.add(listener);
    if (listeners.size === 1) connect();

    return () => {
      listeners.delete(listener);
      if (listeners.size !== 0) return;
      const generation = ++releaseGeneration;
      releaseTimer = schedule(() => {
        releaseTimer = null;
        if (listeners.size === 0 && generation === releaseGeneration) stop();
      }, 0);
    };
  }

  return {
    subscribe,
    getSnapshot: () => snapshot,
    dismissToast,
    recordPendingLocationUpdate: locationOrigins.record,
    cancelPendingLocationUpdate: locationOrigins.cancel,
    markRead: () => {
      if (snapshot.unreadCount > 0) publish({ unreadCount: 0 });
    },
  };
}
