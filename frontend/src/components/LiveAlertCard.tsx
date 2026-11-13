import type { AlertEvent } from "../types/api";
import { formatLocalTimestamp } from "../lib/formatTimestamp.mjs";

const categoryLabels = {
  delivery_zone: "Delivery zone",
  restricted_zone: "Restricted zone",
  toll_zone: "Toll zone",
  customer_area: "Customer area",
};

export function LiveAlertCard({ event, compact = false }: { event: AlertEvent; compact?: boolean }) {
  const isEntry = event.event_type === "entry";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${isEntry ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
          {isEntry ? "Entry" : "Exit"}
        </span>
        <time className="text-[10px] text-slate-500" dateTime={event.timestamp}>{formatLocalTimestamp(event.timestamp)}</time>
      </div>
      <p className="text-sm font-semibold text-slate-900">
        {event.vehicle.vehicle_number || event.vehicle.vehicle_id}
        <span className="font-normal text-slate-600"> · {event.vehicle.driver_name}</span>
      </p>
      <p className="text-xs text-slate-700">
        {event.geofence.geofence_name}
        <span className="text-slate-500"> · {categoryLabels[event.geofence.category]}</span>
      </p>
      <p className="text-[11px] tabular-nums text-slate-500">
        {event.location.latitude.toFixed(6)}, {event.location.longitude.toFixed(6)}
        {compact && <span className="sr-only"> Coordinates</span>}
      </p>
    </div>
  );
}
