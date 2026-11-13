import type { AlertEvent } from "../types/api";

export const DESKTOP_NOTIFICATIONS_KEY: string;
export const DESKTOP_NOTIFICATION_CLAIM_PREFIX: string;
export function rememberLiveEvent(seenIds: Set<string>, eventId: string, maximum?: number): boolean;
export function notificationSupport(scope?: { Notification?: unknown }): boolean;
export function savedNotificationPreference(storage?: Storage): boolean;
export function saveNotificationPreference(enabled: boolean, storage?: Storage): void;
export function showDesktopAlert(
  event: AlertEvent,
  options: { enabled: boolean; NotificationAPI?: typeof Notification; onFocus?: () => void },
): Notification | null;
export function showDesktopAlertOnce(
  event: AlertEvent,
  options: {
    enabled: boolean;
    NotificationAPI?: typeof Notification;
    locks?: LockManager;
    storage?: Storage;
    onFocus?: () => void;
    now?: () => number;
    random?: () => number;
    schedule?: (callback: () => void, delay: number) => unknown;
    settle?: (delay: number) => Promise<unknown>;
  },
): Promise<Notification | null>;
