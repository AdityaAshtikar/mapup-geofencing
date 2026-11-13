import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { ErrorState, LoadingState } from "../components/PageState";
import { SearchableSelect } from "../components/SearchableSelect";
import { ALERT_PAGE_SIZE, pageItems } from "../lib/pagination.mjs";
import { formatLocalTimestamp } from "../lib/formatTimestamp.mjs";
import { alertConfigurationPolicy } from "../lib/alertConfigurationPolicy.mjs";
import { updateAlertCaches } from "../lib/queryCacheWrites.mjs";
import { AlertConnectionStatus } from "../components/AlertConnectionStatus";
import { LiveAlertCard } from "../components/LiveAlertCard";
import { useAlerts } from "../components/AlertProvider";
import type { AlertEventType, AlertRule, ConfigureAlertRequest, GeofenceCategory } from "../types/api";
import type { Geofence, Vehicle } from "../types/api";

const eventTypes: { value: AlertEventType; label: string; description: string }[] = [
  { value: "entry", label: "Entry", description: "When a vehicle enters the geofence" },
  { value: "exit", label: "Exit", description: "When a vehicle leaves the geofence" },
  { value: "both", label: "Both", description: "For entry and exit events" },
];

const categoryNames: Record<GeofenceCategory, string> = {
  delivery_zone: "Delivery zone",
  restricted_zone: "Restricted zone",
  toll_zone: "Toll zone",
  customer_area: "Customer area",
};

const geofenceLabel = (geofence: Geofence) => geofence.name;
const geofenceOptionLabel = (geofence: Geofence) => `${geofence.name} · ${categoryNames[geofence.category]}`;
const geofenceSearchText = (geofence: Geofence) => `${geofence.name} ${geofence.category} ${categoryNames[geofence.category]}`;
const geofenceValue = (geofence: Geofence) => geofence.id;
const vehicleLabel = (vehicle: Vehicle) => `${vehicle.vehicle_number} · ${vehicle.driver_name}`;
const vehicleSearchText = (vehicle: Vehicle) => `${vehicle.vehicle_number} ${vehicle.driver_name}`;
const vehicleValue = (vehicle: Vehicle) => vehicle.id;
const PAGE_SIZE = ALERT_PAGE_SIZE;

function formatDate(value: string): string {
  return formatLocalTimestamp(value);
}

export function AlertsPage() {
  const queryClient = useQueryClient();
  const [geofenceId, setGeofenceId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [rulePage, setRulePage] = useState(1);
  const [livePage, setLivePage] = useState(1);
  const [formGeofenceId, setFormGeofenceId] = useState("");
  const [formVehicleId, setFormVehicleId] = useState("");
  const [eventType, setEventType] = useState<AlertEventType | "">("");
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const { connectionState, retryDelay, recentAlerts, messageWarning } = useAlerts();

  const geofencesQuery = useQuery({
    queryKey: ["geofences", ""],
    queryFn: () => api.listGeofences(),
  });
  const vehiclesQuery = useQuery({
    queryKey: ["vehicles"],
    queryFn: () => api.listVehicles(),
  });
  const alertsQuery = useQuery({
    queryKey: ["alerts", geofenceId, vehicleId],
    queryFn: () => api.listAlerts({
      geofence_id: geofenceId || undefined,
      vehicle_id: vehicleId || undefined,
    }),
  });
  const geofences = geofencesQuery.data?.geofences ?? [];
  const vehicles = vehiclesQuery.data?.vehicles ?? [];
  const selectedFormGeofence = geofences.find((geofence) => geofence.id === formGeofenceId);
  const configurationPolicy = alertConfigurationPolicy(selectedFormGeofence);
  const automaticRestrictedMonitoring = configurationPolicy.mode === "automatic";
  const alertRules = alertsQuery.data?.alerts ?? [];
  const rulePageData = pageItems(alertRules, rulePage, PAGE_SIZE);
  const livePageData = pageItems(recentAlerts, livePage, PAGE_SIZE);
  useEffect(() => setRulePage(1), [geofenceId, vehicleId]);
  useEffect(() => setRulePage(rulePageData.page), [rulePageData.page]);
  useEffect(() => setLivePage(livePageData.page), [livePageData.page]);
  const newestLiveEventId = recentAlerts[0]?.event_id;
  useEffect(() => { if (newestLiveEventId) setLivePage(1); }, [newestLiveEventId]);

  const configureAlert = useMutation({
    mutationFn: (request: ConfigureAlertRequest) => api.configureAlert(request),
    onSuccess: async (created) => {
      const target = created.vehicle_id ? "the selected vehicle" : "all vehicles";
      setSuccessMessage(`Alert rule created for ${target} (${created.event_type}).`);
      setFormError("");
      setFormGeofenceId("");
      setFormVehicleId("");
      setEventType("");
      await updateAlertCaches(queryClient, created);
    },
    onError: (error) => {
      setSuccessMessage("");
      setFormError(error instanceof Error ? error.message : "Could not configure the alert rule.");
    },
  });

  function submitConfiguration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSuccessMessage("");
    setFormError("");
    if (!formGeofenceId) {
      setFormError("Choose a geofence for this alert rule.");
      return;
    }
    if (automaticRestrictedMonitoring) {
      setFormError("Restricted zones are monitored automatically for entry and exit events; a manual rule is not needed.");
      return;
    }
    if (!eventType) {
      setFormError("Choose entry, exit, or both events.");
      return;
    }
    configureAlert.mutate({
      geofence_id: formGeofenceId,
      ...(formVehicleId ? { vehicle_id: formVehicleId } : {}),
      event_type: eventType,
    });
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Notifications</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Alerts</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Configure geofence event rules and watch matching vehicle events arrive live.</p>
        </div>
        <AlertConnectionStatus state={connectionState} retryDelay={retryDelay} />
      </div>

      {messageWarning && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800" role="status">{messageWarning}</p>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(340px,0.8fr)_minmax(0,1.2fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Rule setup</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">Configure an alert</h2>
            <p className="mt-1 text-xs text-slate-500">A blank vehicle selection applies this rule to every vehicle.</p>
          </div>

          {geofencesQuery.isPending && <div className="mt-4"><LoadingState title="Loading geofences" message="Preparing rule options…" /></div>}
          {geofencesQuery.isError && (
            <div className="mt-4">
              <ErrorState title="Could not load geofences" message={geofencesQuery.error instanceof Error ? geofencesQuery.error.message : "Try again in a moment."} onRetry={() => void geofencesQuery.refetch()} />
            </div>
          )}
          {vehiclesQuery.isError && (
            <div className="mt-4">
              <ErrorState title="Could not load vehicles" message={vehiclesQuery.error instanceof Error ? vehiclesQuery.error.message : "Try again in a moment."} onRetry={() => void vehiclesQuery.refetch()} />
            </div>
          )}

          <form className="mt-5 space-y-4" onSubmit={submitConfiguration}>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Geofence <span className="text-rose-600">*</span></span>
              <SearchableSelect
                disabled={geofencesQuery.isPending || geofencesQuery.isError || geofences.length === 0 || configureAlert.isPending}
                emptyMessage="No geofences match that name or category."
                getLabel={geofenceOptionLabel}
                getSearchText={geofenceSearchText}
                getValue={geofenceValue}
                label="Geofence"
                onChange={(id) => {
                  setFormGeofenceId(id);
                  setFormError("");
                  if (alertConfigurationPolicy(geofences.find((geofence) => geofence.id === id)).mode === "automatic") {
                    setFormVehicleId("");
                    setEventType("");
                  }
                }}
                options={geofences}
                placeholder="Search geofences…"
                value={formGeofenceId}
              />
              {geofencesQuery.isSuccess && geofences.length === 0 && <span className="mt-1 block text-[11px] text-slate-500">Create a geofence before configuring an alert.</span>}
            </label>
            {automaticRestrictedMonitoring ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-5 text-rose-900" role="status">
                <p className="font-semibold">Automatically monitored</p>
                <p>{configurationPolicy.notice}</p>
              </div>
            ) : (
              <>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Vehicle <span className="font-normal text-slate-400">(optional)</span></span>
              <SearchableSelect
                disabled={vehiclesQuery.isPending || vehiclesQuery.isError || configureAlert.isPending}
                emptyMessage="No vehicles match that number or driver name."
                emptySelectionLabel="All vehicles"
                getLabel={vehicleLabel}
                getSearchText={vehicleSearchText}
                getValue={vehicleValue}
                label="Vehicle"
                onChange={setFormVehicleId}
                options={vehicles}
                placeholder="Search vehicles…"
                value={formVehicleId}
              />
            </label>
            <fieldset>
              <legend className="mb-2 text-xs font-semibold text-slate-700">Event type <span className="text-rose-600">*</span></legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {eventTypes.map((option) => (
                  <label className={`cursor-pointer rounded-xl border p-3 transition ${eventType === option.value ? "border-blue-300 bg-blue-50 ring-1 ring-blue-100" : "border-slate-200 hover:border-slate-300"}`} key={option.value}>
                    <span className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <input checked={eventType === option.value} name="event_type" onChange={() => setEventType(option.value)} type="radio" value={option.value} />
                      {option.label}
                    </span>
                    <span className="mt-1 block text-[10px] leading-4 text-slate-500">{option.description}</span>
                  </label>
                ))}
              </div>
            </fieldset>

              </>
            )}

            {formError && <InlineMessage kind="error" message={formError} />}
            {successMessage && <InlineMessage kind="success" message={successMessage} />}
            {configureAlert.isPending && <LoadingState title="Saving alert rule" message="The backend is validating this rule…" />}
            <button className="w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300" disabled={configureAlert.isPending || geofencesQuery.isError || geofences.length === 0 || automaticRestrictedMonitoring} type="submit">
              {automaticRestrictedMonitoring ? "Automatic monitoring active" : configureAlert.isPending ? "Saving rule…" : "Configure alert"}
            </button>
          </form>
          <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] leading-5 text-slate-500">Configured rules can be viewed here. The backend does not provide edit or delete operations.</p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Configured rules</h2>
              <p className="mt-0.5 text-xs text-slate-500">Choose filters to narrow the rules returned by the API.</p>
            </div>
            {alertsQuery.isSuccess && <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-600">{alertRules.length} rule(s)</span>}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label>
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Geofence</span>
              <SearchableSelect compact emptyMessage="No geofences match that name or category." emptySelectionLabel="All geofences" getLabel={geofenceLabel} getSearchText={geofenceSearchText} getValue={geofenceValue} label="Filter geofences" onChange={setGeofenceId} options={geofences} placeholder="Search geofences…" value={geofenceId} />
            </label>
            <label>
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Vehicle</span>
              <SearchableSelect compact emptyMessage="No vehicles match that number or driver name." emptySelectionLabel="All vehicles" getLabel={vehicleLabel} getSearchText={vehicleSearchText} getValue={vehicleValue} label="Filter vehicles" onChange={setVehicleId} options={vehicles} placeholder="Search vehicles…" value={vehicleId} />
            </label>
          </div>
          <div className="mt-4">
            {alertsQuery.isPending && <LoadingState title="Loading alert rules" message="Fetching configured rules…" />}
            {alertsQuery.isError && (
              <ErrorState title="Could not load alert rules" message={alertsQuery.error instanceof Error ? alertsQuery.error.message : "Try again in a moment."} onRetry={() => void alertsQuery.refetch()} />
            )}
            {alertsQuery.isSuccess && alertRules.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-700">No alert rules found</p>
                <p className="mt-1 text-xs text-slate-500">Configure a rule or change the filters above.</p>
              </div>
            )}
            {alertsQuery.isSuccess && alertRules.length > 0 && (
              <>
              <ul className="divide-y divide-slate-100">
                {rulePageData.items.map((rule) => <AlertRuleRow key={rule.alert_id} rule={rule} />)}
              </ul>
              <PaginationControls section="configurations" currentPage={rulePageData.page} pageCount={rulePageData.pageCount} start={rulePageData.start} end={rulePageData.end} total={rulePageData.total} onPageChange={setRulePage} />
              </>
            )}
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-700">Live feed</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">Recent notifications</h2>
            <p className="mt-1 text-xs text-slate-500">Shows up to 50 events received across the application while it is open.</p>
          </div>
          <AlertConnectionStatus state={connectionState} retryDelay={retryDelay} />
        </div>
        <div className="mt-4">
          {recentAlerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-9 text-center">
              <p className="text-sm font-medium text-slate-700">No live alerts received yet</p>
              <p className="mt-1 text-xs text-slate-500">Live events appear here while the application is open.</p>
            </div>
          ) : (
            <>
            <ol className="grid gap-3 md:grid-cols-2">
              {livePageData.items.map((alert) => (
                <li className="rounded-xl border border-slate-200 p-4" key={alert.event_id}>
                  <LiveAlertCard event={alert} />
                </li>
              ))}
            </ol>
            <PaginationControls section="alerts" currentPage={livePageData.page} pageCount={livePageData.pageCount} start={livePageData.start} end={livePageData.end} total={livePageData.total} onPageChange={setLivePage} />
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function PaginationControls({ section, currentPage, pageCount, start, end, total, onPageChange }: {
  section: string; currentPage: number; pageCount: number; start: number; end: number; total: number; onPageChange: (page: number) => void;
}) {
  const pages = Array.from({ length: pageCount }, (_, index) => index + 1);
  return (
    <nav aria-label={`${section} pagination`} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
      <p className="text-xs text-slate-500">Showing {start}–{end} of {total} {section}</p>
      <div className="flex flex-wrap items-center gap-1">
        <button aria-label={`Previous ${section} page`} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40" disabled={currentPage <= 1} onClick={() => onPageChange(currentPage - 1)} type="button">Previous</button>
        {pages.map((page) => <button aria-current={page === currentPage ? "page" : undefined} aria-label={`${section} page ${page}`} className={`h-8 min-w-8 rounded-lg px-2 text-xs font-semibold ${page === currentPage ? "bg-blue-700 text-white" : "text-slate-600 hover:bg-slate-100"}`} key={page} onClick={() => onPageChange(page)} type="button">{page}</button>)}
        <button aria-label={`Next ${section} page`} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40" disabled={currentPage >= pageCount} onClick={() => onPageChange(currentPage + 1)} type="button">Next</button>
      </div>
    </nav>
  );
}

function AlertRuleRow({ rule }: { rule: AlertRule }) {
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900">{rule.geofence_name}</p>
        <p className="mt-1 truncate text-xs text-slate-600">{rule.vehicle_number || "All vehicles"}</p>
        <p className="mt-1 text-[10px] text-slate-400">Created {formatDate(rule.created_at)}</p>
      </div>
      <div className="flex items-center gap-2 self-start sm:self-auto">
        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold capitalize text-blue-700">{rule.event_type}</span>
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${rule.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{rule.status}</span>
      </div>
    </li>
  );
}

function InlineMessage({ kind, message }: { kind: "error" | "success"; message: string }) {
  return (
    <p className={`rounded-xl border px-3 py-2.5 text-xs ${kind === "error" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`} role={kind === "error" ? "alert" : "status"}>
      {message}
    </p>
  );
}
