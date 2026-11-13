import type { AlertConnectionState } from "../lib/alertFeedStore.mjs";

const statusStyles: Record<AlertConnectionState, { label: string; color: string; dot: string }> = {
  connecting: { label: "Connecting", color: "bg-blue-50 text-blue-700 ring-blue-200", dot: "animate-pulse bg-blue-500" },
  connected: { label: "Connected", color: "bg-emerald-50 text-emerald-700 ring-emerald-200", dot: "bg-emerald-500" },
  reconnecting: { label: "Reconnecting", color: "bg-amber-50 text-amber-800 ring-amber-200", dot: "animate-pulse bg-amber-500" },
  disconnected: { label: "Disconnected", color: "bg-slate-100 text-slate-600 ring-slate-200", dot: "bg-slate-400" },
};

export function AlertConnectionStatus({ state, retryDelay, compact = false }: {
  state: AlertConnectionState;
  retryDelay: number | null;
  compact?: boolean;
}) {
  const status = statusStyles[state];
  return (
    <div aria-label={`Live alerts ${status.label.toLowerCase()}${state === "disconnected" && retryDelay !== null ? `, retry in ${Math.ceil(retryDelay / 1000)} seconds` : ""}`} aria-live="polite" className={`inline-flex min-w-0 items-center gap-2 rounded-full px-2.5 py-1.5 text-[10px] font-semibold ring-1 ring-inset ${status.color}`} role="status">
      <span className={`h-2 w-2 shrink-0 rounded-full ${status.dot}`} />
      {compact && <span className="truncate">{status.label}</span>}
      {!compact && <span className="truncate">Live alerts {status.label.toLowerCase()}{state === "disconnected" && retryDelay !== null ? ` · retry in ${Math.ceil(retryDelay / 1000)}s` : ""}</span>}
    </div>
  );
}
