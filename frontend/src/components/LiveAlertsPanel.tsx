import { useState } from "react";
import { Link } from "react-router";
import { AlertConnectionStatus } from "./AlertConnectionStatus";
import { LiveAlertCard } from "./LiveAlertCard";
import { useAlerts } from "./AlertProvider";

function LiveAlertList({ onNavigate, id, hidden = false }: { onNavigate?: () => void; id: string; hidden?: boolean }) {
  const { recentAlerts, unreadCount, markRead } = useAlerts();
  return (
    <div className="flex min-h-0 flex-1 flex-col" hidden={hidden} id={id}>
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <span className="text-xs text-slate-500">Latest events</span>
        {unreadCount > 0 && (
          <button className="text-[10px] font-semibold text-blue-700 hover:text-blue-900" onClick={markRead} type="button">
            Mark {unreadCount > 1 ? "all as read" : "as read"}
          </button>
        )}
      </div>
      <ol aria-label="Recent live alerts" className={`min-h-0 flex-1 space-y-2 overflow-y-auto p-4 ${recentAlerts.length === 0 ? "flex flex-col" : ""}`}>
        {recentAlerts.length === 0 ? (
          <li className="my-auto rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-sm font-medium text-slate-700">No live alerts yet</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">New entry and exit events will appear here while the app is open.</p>
          </li>
        ) : recentAlerts.map((event) => (
          <li className="rounded-xl border border-slate-200 bg-white p-3" key={event.event_id}>
            <LiveAlertCard event={event} />
          </li>
        ))}
      </ol>
      <div className="border-t border-slate-100 px-4 py-3">
        <Link className="block rounded-lg px-3 py-2 text-center text-xs font-semibold text-blue-700 hover:bg-blue-50" onClick={onNavigate} to="/alerts">
          View all alerts
        </Link>
      </div>
    </div>
  );
}

export function GlobalAlertToasts({ collapsed = false }: { collapsed?: boolean }) {
  const { toastAlerts, dismissToast } = useAlerts();
  if (toastAlerts.length === 0) return null;
  return (
    <div aria-live="polite" aria-relevant="additions" className={`fixed right-4 top-4 z-[1000] flex max-h-[70vh] w-[min(420px,calc(100vw-2rem))] flex-col gap-2 overflow-y-auto ${collapsed ? "xl:right-[68px]" : "xl:right-[336px] 2xl:right-[366px]"}`} role="region" aria-label="Live alert notifications">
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

export function LiveAlertsPanel({ collapsed, onCollapsedChange }: {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  const { connectionState, retryDelay, unreadCount } = useAlerts();
  const [mobileOpen, setMobileOpen] = useState(false);
  const countLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <>
      <aside aria-label="Live Alerts panel" className={`fixed bottom-0 right-0 top-[69px] z-30 hidden flex-col border-l border-slate-200 bg-white xl:flex ${collapsed ? "w-[52px]" : "w-[320px] 2xl:w-[350px]"} transition-[width] duration-200`}>
        <div className={`flex min-h-[64px] items-center border-b border-slate-100 ${collapsed ? "justify-center px-1.5" : "gap-2 px-4"}`}>
          {!collapsed && <div className="flex min-w-0 flex-1 items-center gap-2">
            <h2 className="shrink-0 text-sm font-semibold text-slate-900">Live Alerts</h2>
            <AlertConnectionStatus compact retryDelay={retryDelay} state={connectionState} />
          </div>}
          {!collapsed && unreadCount > 0 && <span aria-label={`${unreadCount} unread alerts`} className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">{countLabel}</span>}
          <button aria-controls="desktop-live-alerts-content" aria-expanded={!collapsed} aria-label={collapsed ? "Expand live alerts" : "Collapse live alerts"} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1" onClick={() => onCollapsedChange(!collapsed)} type="button">
            <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
              <path d={collapsed ? "m14 18-6-6 6-6" : "m10 18 6-6-6-6"} />
            </svg>
          </button>
        </div>
        <LiveAlertList hidden={collapsed} id="desktop-live-alerts-content" />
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
      {mobileOpen && <div className="fixed inset-x-0 bottom-0 top-[102px] z-50 bg-slate-950/40 lg:top-[69px] xl:hidden" onClick={() => setMobileOpen(false)}>
        <section
          aria-modal="true"
          aria-labelledby="mobile-live-alerts-title"
          className="absolute inset-0 flex flex-col rounded-t-3xl bg-white shadow-2xl"
          id="mobile-live-alerts-drawer"
          onClick={(event) => event.stopPropagation()}
          role="dialog"
        >
          <div className="flex min-h-[64px] items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="shrink-0 text-base font-semibold text-slate-900" id="mobile-live-alerts-title">Live Alerts</h2>
              <AlertConnectionStatus compact retryDelay={retryDelay} state={connectionState} />
            </div>
            <button aria-label="Close live alerts drawer" className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl px-3 text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" onClick={() => setMobileOpen(false)} type="button">Close</button>
          </div>
          <LiveAlertList id="mobile-live-alerts-content" onNavigate={() => setMobileOpen(false)} />
        </section>
      </div>}

      <GlobalAlertToasts collapsed={collapsed} />
    </>
  );
}
