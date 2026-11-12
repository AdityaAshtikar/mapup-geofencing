import type { AlertEvent } from "../types/api";

export interface AlertToast {
  id: string;
  event: AlertEvent;
}

export function enqueueAlertToast(toasts: AlertToast[], event: AlertEvent): AlertToast[];
export function removeAlertToast(toasts: AlertToast[], id: string): AlertToast[];
