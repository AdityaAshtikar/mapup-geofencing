import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { API_BASE_URL } from "../lib/api";
import { alertWebSocketUrl, createAlertFeedStore } from "../lib/alertFeedStore.mjs";
import type { AlertFeedSnapshot } from "../lib/alertFeedStore.mjs";

const store = createAlertFeedStore({ getWebSocketUrl: () => alertWebSocketUrl(API_BASE_URL) });

interface AlertsContextValue extends AlertFeedSnapshot {
  dismissToast(eventId: string): void;
  markRead(): void;
  recordPendingLocationUpdate(input: {
    vehicleId: string;
    latitude: number;
    longitude: number;
    timestamp: string;
  }): string;
  cancelPendingLocationUpdate(mutationId: string): boolean;
}

const AlertsContext = createContext<AlertsContextValue | null>(null);

export function AlertProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const value = useMemo<AlertsContextValue>(() => ({
    ...snapshot,
    dismissToast: store.dismissToast,
    markRead: store.markRead,
    recordPendingLocationUpdate: store.recordPendingLocationUpdate,
    cancelPendingLocationUpdate: store.cancelPendingLocationUpdate,
  }), [snapshot]);

  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>;
}

export function useAlerts(): AlertsContextValue {
  const value = useContext(AlertsContext);
  if (!value) throw new Error("useAlerts must be used inside AlertProvider");
  return value;
}
