import type { AlertEvent } from "../types/api";

export const DESKTOP_NOTIFICATIONS_KEY: string;
export function rememberLiveEvent(seenIds: Set<string>, eventId: string, maximum?: number): boolean;
export function notificationSupport(scope?: { Notification?: unknown }): boolean;
export function savedNotificationPreference(storage?: Storage): boolean;
export function saveNotificationPreference(enabled: boolean, storage?: Storage): void;
export function showDesktopAlert(
  event: AlertEvent,
  options: { enabled: boolean; NotificationAPI?: typeof Notification; onFocus?: () => void },
): Notification | null;
