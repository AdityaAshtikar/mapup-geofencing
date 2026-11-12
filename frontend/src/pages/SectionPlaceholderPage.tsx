import { useLocation } from "react-router";
import { Icon, type IconName } from "../components/Icon";

const pageContent: Record<string, { title: string; summary: string; icon: IconName }> = {
  "/geofences": {
    title: "Geofences",
    summary: "Create and review monitored areas, with their boundaries ready to appear on the map.",
    icon: "geofences",
  },
  "/vehicles": {
    title: "Vehicles",
    summary: "Register fleet vehicles and follow their latest reported locations.",
    icon: "vehicles",
  },
  "/alerts": {
    title: "Alerts",
    summary: "Configure geofence event rules and receive matching live notifications.",
    icon: "alerts",
  },
  "/violations/history": {
    title: "Violation history",
    summary: "Review recorded entry and exit events with vehicle, zone, and date filters.",
    icon: "history",
  },
};

export function SectionPlaceholderPage() {
  const { pathname } = useLocation();
  const page = pageContent[pathname] ?? pageContent["/geofences"];

  return (
    <div className="space-y-7">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Workspace section</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">{page.title}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">{page.summary}</p>
      </div>
      <section className="flex min-h-[360px] flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center shadow-sm">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
          <Icon className="h-7 w-7" name={page.icon} />
        </span>
        <h2 className="mt-5 text-lg font-semibold text-slate-900">This section is ready for feature work</h2>
        <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">The application shell, typed API client, route, and shared loading and error states are ready. The page functionality will be added in a later milestone.</p>
      </section>
    </div>
  );
}
