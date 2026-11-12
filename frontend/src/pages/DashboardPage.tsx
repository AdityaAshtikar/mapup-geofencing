import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import { ErrorState, LoadingState } from "../components/PageState";
import { Icon, type IconName } from "../components/Icon";
import { useDesktopNotificationPreference } from "../hooks/useDesktopNotificationPreference";

const shortcuts: { title: string; description: string; to: string; icon: IconName; number: string }[] = [
  { title: "Geofence network", description: "Review monitored areas", to: "/geofences", icon: "geofences", number: "01" },
  { title: "Vehicle fleet", description: "Explore registered vehicles", to: "/vehicles", icon: "vehicles", number: "02" },
  { title: "Alerts & history", description: "Follow configured events", to: "/alerts", icon: "alerts", number: "03" },
];

export function DashboardPage() {
  const desktopNotifications = useDesktopNotificationPreference();
  const health = useQuery({
    queryKey: ["api-health"],
    queryFn: api.health,
    retry: 1,
    staleTime: 30_000,
  });

  return (
    <div className="space-y-7">
      <section className="relative isolate overflow-hidden rounded-[28px] bg-[#172b46] px-6 py-8 text-white shadow-xl shadow-slate-900/10 sm:px-9 sm:py-10">
        <div aria-hidden="true" className="absolute -right-16 -top-28 -z-10 h-80 w-80 rounded-full border border-cyan-200/10" />
        <div aria-hidden="true" className="absolute -right-5 -top-16 -z-10 h-60 w-60 rounded-full border border-cyan-200/10" />
        <div aria-hidden="true" className="absolute bottom-[-130px] right-[22%] -z-10 h-64 w-64 rounded-full bg-blue-500/15 blur-3xl" />
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">Operations overview</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Geospatial operations, in one place.</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300 sm:text-base">
            Your workspace for vehicle movement, monitored zones, and the events that connect them.
          </p>
        </div>
        <div className="mt-7 flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.07] px-3 py-2 text-xs font-medium text-slate-200">
            <span className={`h-2 w-2 rounded-full ${health.isSuccess ? "bg-emerald-400" : health.isError ? "bg-rose-400" : "bg-amber-300"}`} />
            {health.isSuccess ? "API connected" : health.isError ? "API unavailable" : "Checking API"}
          </div>
          <span className="text-xs text-slate-400">Backend health check</span>
        </div>
      </section>

      <section aria-labelledby="desktop-notifications-title" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Preferences</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900" id="desktop-notifications-title">Desktop notifications</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Show a Windows/browser notification when a live entry or exit alert arrives while this dashboard is open.</p>
            <p aria-live="polite" className="mt-2 text-xs font-medium text-slate-700">
              {!desktopNotifications.supported ? "Status: Not supported by this browser" : desktopNotifications.permission === "denied" ? "Status: Permission denied" : desktopNotifications.enabled ? "Status: Enabled" : desktopNotifications.permission === "granted" ? "Status: Allowed, but disabled" : "Status: Not yet requested"}
            </p>
            {desktopNotifications.permission === "denied" && <p className="mt-1 text-xs text-amber-800">Allow notifications for this site in your browser’s site settings, then return here.</p>}
          </div>
          <div className="flex shrink-0 gap-2">
            {desktopNotifications.enabled ? (
              <button className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={desktopNotifications.disable} type="button">Disable notifications</button>
            ) : (
              <button className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300" disabled={!desktopNotifications.supported || desktopNotifications.permission === "denied"} onClick={() => void desktopNotifications.enable()} type="button">{desktopNotifications.permission === "granted" ? "Enable notifications" : "Enable Notifications"}</button>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="connection-title" className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">System connection</p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900" id="connection-title">Backend status</h2>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">GET /health</span>
          </div>
          <div className="mt-5">
            {health.isPending && <LoadingState title="Checking connection" message="Contacting the backend…" />}
            {health.isError && (
              <ErrorState
                title="Could not connect to the backend"
                message={health.error instanceof ApiError ? health.error.message : "Try again once the Go API is running."}
                onRetry={() => void health.refetch()}
              />
            )}
            {health.isSuccess && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-emerald-50 px-4 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                    <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" /></svg>
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-emerald-950">API is responding</p>
                    <p className="mt-0.5 text-xs text-emerald-800">Database: {health.data.database}</p>
                  </div>
                </div>
                <p className="text-xs text-emerald-800">Last checked {new Date(health.data.timestamp).toLocaleTimeString()}</p>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Workspace foundation</p>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">Fleet operations are ready</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">Manage geofences and vehicles, configure alerts, and review persisted entry and exit events.</p>
          <div className="mt-5 flex items-center gap-2 text-xs font-semibold text-blue-700">
            <span className="h-2 w-2 rounded-full bg-blue-500" />
            Operations workspace
          </div>
        </div>
      </section>

      <section aria-labelledby="areas-title">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Navigate</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900" id="areas-title">Workspace areas</h2>
          </div>
          <span className="text-xs text-slate-500">Geofences, vehicles, alerts, and history</span>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {shortcuts.map((shortcut) => (
            <Link className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md" key={shortcut.title} to={shortcut.to}>
              <div className="flex items-start justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 transition group-hover:bg-blue-100">
                  <Icon className="h-5 w-5" name={shortcut.icon} />
                </span>
                <span className="text-xs font-semibold tracking-widest text-slate-300">{shortcut.number}</span>
              </div>
              <h3 className="mt-4 text-sm font-semibold text-slate-900">{shortcut.title}</h3>
              <p className="mt-1 text-sm text-slate-500">{shortcut.description}</p>
              <span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
                Open section <Icon className="h-4 w-4 transition group-hover:translate-x-1" name="arrow" />
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
