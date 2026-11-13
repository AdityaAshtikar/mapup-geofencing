import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import { Icon, type IconName } from "./Icon";
import { AlertProvider } from "./AlertProvider";
import { LiveAlertsPanel } from "./LiveAlertsPanel";

const navigation: { label: string; to: string; icon: IconName; end?: boolean }[] = [
  { label: "Dashboard", to: "/dashboard", icon: "dashboard" },
  { label: "Geofences", to: "/geofences", icon: "geofences" },
  { label: "Vehicles", to: "/vehicles", icon: "vehicles" },
  { label: "Alerts", to: "/alerts", icon: "alerts" },
  { label: "Violation history", to: "/violations/history", icon: "history" },
];

function Brand() {
  return (
    <div className="flex items-center gap-3 px-5 py-5">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-950/20">
        <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24">
          <path d="m12 3 7 4v10l-7 4-7-4V7l7-4Z" stroke="currentColor" strokeWidth="1.7" />
          <path d="m5.5 7.5 6.5 4 6.5-4M12 12v8" stroke="currentColor" strokeWidth="1.7" />
        </svg>
      </div>
      <div>
        <p className="text-sm font-bold tracking-wide text-white">MAPUP</p>
        <p className="text-xs text-slate-400">Fleet operations</p>
      </div>
    </div>
  );
}

export function AppShell() {
  const [alertsCollapsed, setAlertsCollapsed] = useState(false);

  return (
    <AlertProvider>
      <div className="min-h-screen bg-[#f5f7fb] text-slate-900">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-[#14243b] text-white lg:flex">
          <Brand />
          <div className="px-5 pt-7 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Workspace</div>
          <nav aria-label="Primary navigation" className="mt-3 space-y-1 px-3">
            {navigation.map((item) => (
              <NavigationLink key={item.to} {...item} />
            ))}
          </nav>
          <div className="mt-auto p-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="text-xs font-semibold text-white">MapUp Geofencing</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">A focused view of your vehicles and virtual boundaries.</p>
            </div>
          </div>
        </aside>

        <div className={`transition-[padding] duration-200 lg:pl-64 ${alertsCollapsed ? "xl:pr-[52px]" : "xl:pr-[320px] 2xl:pr-[350px]"}`}>
          <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
            <div className="mx-auto flex h-[68px] max-w-[1500px] items-center justify-between px-4 sm:px-7">
              <div className="flex items-center gap-3 lg:hidden">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#14243b] text-cyan-300">
                  <span className="text-sm font-black">M</span>
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">MapUp Fleet</p>
                  <p className="text-[11px] text-slate-500">Operations workspace</p>
                </div>
              </div>
              <div className="hidden text-sm text-slate-500 lg:block">Fleet operations <span className="mx-2 text-slate-300">/</span> <span className="font-semibold text-slate-800">Workspace</span></div>
              <div className="flex items-center gap-3">
                <span className="hidden text-xs font-medium text-slate-500 sm:block">MapUp Geofencing Assessment</span>
                <div aria-label="MapUp workspace" className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">MU</div>
              </div>
            </div>
            <nav aria-label="Mobile navigation" className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3 py-2 lg:hidden">
              {navigation.map((item) => (
                <NavigationLink key={item.to} {...item} compact />
              ))}
            </nav>
          </header>

          <main className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 sm:py-9">
            <Outlet />
          </main>
        </div>
        <LiveAlertsPanel collapsed={alertsCollapsed} onCollapsedChange={setAlertsCollapsed} />
      </div>
    </AlertProvider>
  );
}

function NavigationLink({ label, to, icon, compact = false }: (typeof navigation)[number] & { compact?: boolean }) {
  return (
    <NavLink
      className={({ isActive }) =>
        compact
          ? `flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition ${isActive ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"}`
          : `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? "bg-cyan-300/10 text-cyan-200 ring-1 ring-inset ring-cyan-200/10" : "text-slate-400 hover:bg-white/[0.06] hover:text-white"}`
      }
      end={to === "/dashboard"}
      to={to}
    >
      <Icon className="h-[18px] w-[18px] shrink-0" name={icon} />
      <span>{label}</span>
    </NavLink>
  );
}
