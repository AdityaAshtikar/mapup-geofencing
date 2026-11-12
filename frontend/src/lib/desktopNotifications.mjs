export const DESKTOP_NOTIFICATIONS_KEY = "mapup.desktopNotifications.enabled";

export function rememberLiveEvent(seenIds, eventId, maximum = 500) {
  if (seenIds.has(eventId)) return false;
  seenIds.add(eventId);
  if (seenIds.size > maximum) seenIds.delete(seenIds.values().next().value);
  return true;
}

export function notificationSupport(scope = globalThis) {
  return typeof scope.Notification !== "undefined";
}

export function savedNotificationPreference(storage = globalThis.localStorage) {
  try {
    return storage.getItem(DESKTOP_NOTIFICATIONS_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveNotificationPreference(enabled, storage = globalThis.localStorage) {
  try {
    storage.setItem(DESKTOP_NOTIFICATIONS_KEY, String(enabled));
  } catch {
    // Storage may be blocked; desktop notifications remain usable for this session.
  }
}

export function showDesktopAlert(event, { enabled, NotificationAPI = globalThis.Notification, onFocus = () => globalThis.window?.focus() }) {
  if (!enabled || !NotificationAPI || NotificationAPI.permission !== "granted") return null;
  const entering = event.event_type === "entry";
  try {
    const notification = new NotificationAPI(entering ? "Geofence entry" : "Geofence exit", {
      body: `${event.event_type.toUpperCase()} · Vehicle ${event.vehicle.vehicle_number || event.vehicle.vehicle_id} · ${event.geofence.geofence_name} · ${new Date(event.timestamp).toLocaleString()}`,
      tag: event.event_id,
    });
    notification.onclick = () => {
      try { onFocus(); } finally {
        notification.onclick = null;
        notification.close();
      }
    };
    return notification;
  } catch {
    return null;
  }
}
