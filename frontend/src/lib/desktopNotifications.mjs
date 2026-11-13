export const DESKTOP_NOTIFICATIONS_KEY = "mapup.desktopNotifications.enabled";
export const DESKTOP_NOTIFICATION_CLAIM_PREFIX = "mapup.desktopNotification.claim.";
const CLAIM_RETENTION_MS = 5 * 60_000;
const FALLBACK_SETTLE_MS = 40;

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

function claimKey(eventId) {
  return `${DESKTOP_NOTIFICATION_CLAIM_PREFIX}${encodeURIComponent(eventId)}`;
}

function wait(milliseconds) {
  return new Promise((resolve) => globalThis.setTimeout(resolve, milliseconds));
}

function createClaimToken(now, random) {
  let nonce;
  try { nonce = globalThis.crypto?.randomUUID?.(); } catch { /* Use the random fallback below. */ }
  return `${now()}:${nonce ?? `${random().toString(36).slice(2)}-${random().toString(36).slice(2)}`}`;
}

/**
 * Creates a desktop notification at most once per event across tabs when Web
 * Locks are available. Without Web Locks, localStorage uses a short claim
 * settling window; that fallback is best effort because localStorage has no
 * atomic compare-and-set operation.
 */
export async function showDesktopAlertOnce(event, {
  enabled,
  NotificationAPI = globalThis.Notification,
  locks = globalThis.navigator?.locks,
  storage = globalThis.localStorage,
  onFocus = () => globalThis.window?.focus(),
  now = () => Date.now(),
  random = () => Math.random(),
  schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
  settle = wait,
} = {}) {
  if (!enabled || !NotificationAPI || NotificationAPI.permission !== "granted") return null;

  const key = claimKey(event.event_id);
  const claimAndNotify = async (settleMilliseconds) => {
    let claimToken = null;
    if (storage) {
      try {
        const existing = storage.getItem(key);
        const claimedAt = Number(existing?.split(":", 1)[0]);
        if (existing && Number.isFinite(claimedAt) && now() - claimedAt < CLAIM_RETENTION_MS) return null;
        if (existing) storage.removeItem(key);

        claimToken = createClaimToken(now, random);
        storage.setItem(key, claimToken);
        if (settleMilliseconds > 0) await settle(settleMilliseconds);
        if (storage.getItem(key) !== claimToken) return null;
      } catch {
        // If storage is blocked, still show the alert. Web Locks remain the
        // primary cross-tab guarantee when supported.
        claimToken = null;
      }
    }

    const notification = showDesktopAlert(event, { enabled, NotificationAPI, onFocus });
    if (claimToken !== null) {
      try {
        schedule(() => {
          try {
            if (storage.getItem(key) === claimToken) storage.removeItem(key);
          } catch { /* Storage may become unavailable after the notification. */ }
        }, CLAIM_RETENTION_MS);
      } catch { /* Expiration is also checked lazily on the next claim. */ }
    }
    return notification;
  };

  if (locks && typeof locks.request === "function") {
    try {
      return await locks.request(`mapup:desktop-notification:${event.event_id}`, {
        mode: "exclusive",
        ifAvailable: true,
      }, (lock) => lock ? claimAndNotify(0) : null);
    } catch {
      // Use the localStorage fallback if a browser exposes but rejects Web Locks.
    }
  }

  return claimAndNotify(FALLBACK_SETTLE_MS);
}
