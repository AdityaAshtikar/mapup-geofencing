import type { AlertEvent } from "../types/api";

export type AlertConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected";

export interface AlertFeedSnapshot {
  connectionState: AlertConnectionState;
  retryDelay: number | null;
  recentAlerts: AlertEvent[];
  toastAlerts: { id: string; event: AlertEvent }[];
  unreadCount: number;
  messageWarning: string;
}

export interface PendingLocationUpdateContext {
  vehicleId: string;
  latitude: number;
  longitude: number;
  timestamp: string;
}

export interface AlertFeedStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): AlertFeedSnapshot;
  dismissToast(eventId: string): void;
  markRead(): void;
  recordPendingLocationUpdate(input: PendingLocationUpdateContext): string;
  cancelPendingLocationUpdate(mutationId: string): boolean;
}

export function alertWebSocketUrl(apiBaseUrl: string): string;
export function isAlertEvent(value: unknown): value is AlertEvent;
export function createAlertFeedStore(options?: {
  WebSocketAPI?: typeof WebSocket;
  getWebSocketUrl?: () => string;
  schedule?: (callback: () => void, delay: number) => number;
  cancelSchedule?: (timer: number) => void;
  now?: () => number;
  notify?: (event: AlertEvent) => void | null | Promise<void | null>;
}): AlertFeedStore;
