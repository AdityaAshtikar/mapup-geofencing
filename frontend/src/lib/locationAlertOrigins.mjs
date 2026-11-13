const DEFAULT_CONTEXT_TTL_MS = 30_000;
const TIMESTAMP_TOLERANCE_MS = 1_500;
const COORDINATE_TOLERANCE = 0.000001;

function createMutationId(now, random) {
  let uuid;
  try { uuid = globalThis.crypto?.randomUUID?.(); } catch { /* Use the local fallback below. */ }
  return uuid ?? `location-${now()}-${random().toString(36).slice(2)}`;
}

function matchesEvent(context, event) {
  const eventTimestamp = Date.parse(event.timestamp);
  const contextTimestamp = Date.parse(context.timestamp);
  return context.vehicleId === event.vehicle.vehicle_id
    && Math.abs(context.latitude - event.location.latitude) <= COORDINATE_TOLERANCE
    && Math.abs(context.longitude - event.location.longitude) <= COORDINATE_TOLERANCE
    && Number.isFinite(eventTimestamp)
    && Number.isFinite(contextTimestamp)
    && Math.abs(contextTimestamp - eventTimestamp) <= TIMESTAMP_TOLERANCE_MS;
}

export function createLocationAlertOriginTracker({
  now = () => Date.now(),
  random = () => Math.random(),
  schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
  cancelSchedule = (timer) => globalThis.clearTimeout(timer),
  contextTtlMs = DEFAULT_CONTEXT_TTL_MS,
} = {}) {
  const pending = new Map();

  function cancel(mutationId) {
    const context = pending.get(mutationId);
    if (!context) return false;
    cancelSchedule(context.timer);
    pending.delete(mutationId);
    return true;
  }

  function record({ vehicleId, latitude, longitude, timestamp, submittedAt = now() }) {
    const mutationId = createMutationId(now, random);
    const context = {
      mutationId,
      vehicleId,
      latitude,
      longitude,
      timestamp,
      submittedAt,
      expiresAt: submittedAt + contextTtlMs,
      timer: null,
    };
    context.timer = schedule(() => pending.delete(mutationId), contextTtlMs);
    pending.set(mutationId, context);
    return mutationId;
  }

  function isOriginatingEvent(event) {
    const currentTime = now();
    const matches = [];
    for (const [mutationId, context] of pending) {
      if (context.expiresAt <= currentTime) {
        cancel(mutationId);
      } else if (matchesEvent(context, event)) {
        matches.push(context);
      }
    }

    // Ambiguous matches are not suppressed: a false positive could hide a
    // notification from a different update.
    return matches.length === 1;
  }

  function clear() {
    for (const mutationId of pending.keys()) cancel(mutationId);
  }

  return {
    record,
    cancel,
    clear,
    isOriginatingEvent,
    getPendingCount: () => pending.size,
  };
}
