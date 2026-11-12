export function enqueueAlertToast(toasts, event) {
  if (toasts.some((toast) => toast.id === event.event_id)) return toasts;
  return [...toasts, { id: event.event_id, event }];
}

export function removeAlertToast(toasts, id) {
  return toasts.filter((toast) => toast.id !== id);
}
