import { useState } from "react";
import { Link } from "react-router";
import { AlertConnectionStatus } from "./AlertConnectionStatus";
import { LiveAlertCard } from "./LiveAlertCard";
import { useAlerts } from "./AlertProvider";

function LiveAlertList({ onNavigate }: { onNavigate?: () => void }) {
  const { recentAlerts, unreadCount, markRead } = useAlerts();
  return (
    <>
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <span className="text-xs text-slate-500">Latest events</span>
        {unreadCount > 0 && (
          <button className="text-[10px] font-semibold text-blue-700 hover:text-blue-900" onClick={markRead} type="button">
            Mark {unreadCount > 1 ? "all as read" : "as read"}
          </button>
        )}
      </div>
      <ol aria-label="Recent live alerts" className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {recentAlerts.length === 0 ? (
          <li className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-sm font-medium text-slate-700">No live alerts yet</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">New entry and exit events will appear here while the app is open.</p>
          </li>
        ) : recentAlerts.map((event) => (
          <li className="rounded-xl border border-slate-200 bg-white p-3" key={event.event_id}>
            <LiveAlertCard event={event} />
          </li>
        ))}
      </ol>
      <div className="border-t border-slate-100 p-3">
        <Link className="block rounded-lg px-3 py-2 text-center text-xs font-semibold text-blue-700 hover:bg-blue-50" onClick={onNavigate} to="/alerts">
          View all alerts
        </Link>
      </div>
    </>
  );
}

export function GlobalAlertToasts() {
  const { toastAlerts, dismissToast } = useAlerts();
  if (toastAlerts.length === 0) return null;
  return (
    <div aria-live="polite" aria-relevant="additions" className="fixed right-4 top-4 z-[1000] flex max-h-[70vh] w-[min(420px,calc(100vw-2rem))] flex-col gap-2 overflow-y-auto xl:right-[350px]" role="region" aria-label="Live alert notifications">
      {toastAlerts.map(({ id, event }) => (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xl" key={id} role="status">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className={`mb-2 text-xs font-bold uppercase tracking-wide ${event.event_type === "entry" ? "text-emerald-700" : "text-amber-700"}`}>
                Vehicle {event.event_type === "entry" ? "entered" : "exited"} a geofence
              </p>
              <LiveAlertCard compact event={event} />
            </div>
            <button aria-label={`Dismiss ${event.event_type} alert`} className="rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => dismissToast(id)} type="button">×</button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function LiveAlertsPanel() {
  const { connectionState, retryDelay, unreadCount } = useAlerts();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const countLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <>
      <aside aria-label="Live Alerts panel" className={`fixed bottom-0 right-0 top-[68px] z-30 hidden flex-col border-l border-slate-200 bg-white shadow-lg xl:flex ${collapsed ? "w-[68px]" : "w-[320px] 2xl:w-[350px]"}`}>
        <div className={`flex min-h-[76px] items-center border-b border-slate-100 ${collapsed ? "flex-col justify-center gap-2 px-2" : "justify-between gap-2 px-4"}`}>
          {!collapsed && <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">Live Alerts</h2>
            <div className="mt-1"><AlertConnectionStatus compact retryDelay={retryDelay} state={connectionState} /></div>
          </div>}
          {unreadCount > 0 && <span aria-label={`${unreadCount} unread alerts`} className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">{countLabel}</span>}
          <button aria-expanded={!collapsed} aria-label={collapsed ? "Expand live alerts" : "Collapse live alerts"} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setCollapsed((value) => !value)} type="button">
            <span aria-hidden="true">{collapsed ? "‹" : "›"}</span>
          </button>
        </div>
        {!collapsed && <LiveAlertList />}
      </aside>

      <button
        aria-controls="mobile-live-alerts-drawer"
        aria-expanded={mobileOpen}
        aria-label={mobileOpen ? "Close live alerts" : `Open live alerts${unreadCount ? `, ${unreadCount} unread` : ""}`}
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-[#14243b] px-4 py-3 text-sm font-semibold text-white shadow-xl ring-1 ring-white/20 xl:hidden"
        onClick={() => setMobileOpen((value) => !value)}
        type="button"
      >
        <span>Live alerts</span>
        {unreadCount > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px]">{countLabel}</span>}
      </button>
      {mobileOpen && <div className="fixed inset-0 z-50 bg-slate-950/40 xl:hidden" onClick={() => setMobileOpen(false)}>
        <section
          aria-modal="true"
          aria-labelledby="mobile-live-alerts-title"
          className="absolute inset-x-0 bottom-0 top-16 flex max-h-[calc(100dvh-4rem)] flex-col rounded-t-3xl bg-white shadow-2xl"
          id="mobile-live-alerts-drawer"
          onClick={(event) => event.stopPropagation()}
          role="dialog"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900" id="mobile-live-alerts-title">Live Alerts</h2>
              <div className="mt-1"><AlertConnectionStatus retryDelay={retryDelay} state={connectionState} /></div>
            </div>
            <button aria-label="Close live alerts drawer" className="rounded-xl px-3 py-2 text-slate-600 hover:bg-slate-100" onClick={() => setMobileOpen(false)} type="button">Close</button>
          </div>
          <LiveAlertList onNavigate={() => setMobileOpen(false)} />
        </section>
      </div>}

      <GlobalAlertToasts />
    </>
  );
}
