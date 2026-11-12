import { useState } from "react";
import { DESKTOP_NOTIFICATIONS_KEY, notificationSupport, savedNotificationPreference, saveNotificationPreference } from "../lib/desktopNotifications.mjs";

type PermissionState = NotificationPermission | "unsupported";

export function useDesktopNotificationPreference() {
  const supported = notificationSupport();
  const [permission, setPermission] = useState<PermissionState>(supported ? Notification.permission : "unsupported");
  const [enabled, setEnabled] = useState(() => supported && Notification.permission === "granted" && savedNotificationPreference());

  async function enable() {
    if (!supported) return;
    let nextPermission = Notification.permission;
    if (nextPermission === "default") {
      try {
        nextPermission = await Notification.requestPermission();
      } catch {
        nextPermission = Notification.permission;
      }
    }
    setPermission(nextPermission);
    const nextEnabled = nextPermission === "granted";
    setEnabled(nextEnabled);
    saveNotificationPreference(nextEnabled);
  }

  function disable() {
    setEnabled(false);
    saveNotificationPreference(false);
  }

  return { enabled, permission, supported, enable, disable, storageKey: DESKTOP_NOTIFICATIONS_KEY };
}
