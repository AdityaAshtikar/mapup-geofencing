import { useState } from "react";
import type { FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { ErrorState, LoadingState } from "../components/PageState";
import { SearchableSelect } from "../components/SearchableSelect";
import type { Geofence, GeofenceCategory, Vehicle, Violation, ViolationHistoryParams } from "../types/api";

const PAGE_SIZE = 50;
const MAX_RESULTS = 500;

type HistoryFilters = Omit<ViolationHistoryParams, "limit">;

const categoryLabels: Record<GeofenceCategory, string> = {
  delivery_zone: "Delivery zone",
  restricted_zone: "Restricted zone",
  toll_zone: "Toll zone",
  customer_area: "Customer area",
};
const vehicleLabel = (vehicle: Vehicle) => `${vehicle.vehicle_number} · ${vehicle.driver_name}`;
const vehicleSearchText = (vehicle: Vehicle) => `${vehicle.vehicle_number} ${vehicle.driver_name}`;
const vehicleValue = (vehicle: Vehicle) => vehicle.id;
const geofenceLabel = (geofence: Geofence) => geofence.name;
const geofenceSearchText = (geofence: Geofence) => `${geofence.name} ${geofence.category} ${categoryLabels[geofence.category]}`;
const geofenceValue = (geofence: Geofence) => geofence.id;

function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

function toRfc3339(value: string, label: string): { value?: string; error?: string } {
  if (!value) return {};
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return { error: `Enter a valid ${label} date and time.` };
  return { value: parsed.toISOString() };
}

function ViolationCard({ violation }: { violation: Violation }) {
  const isEntry = violation.event_type === "entry";
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{violation.vehicle_number}</p>
          <p className="mt-0.5 truncate text-xs text-slate-600">{violation.geofence_name}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${isEntry ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
          {violation.event_type}
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
        <div>
          <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Timestamp</dt>
          <dd className="mt-1 text-xs text-slate-700"><time dateTime={violation.timestamp}>{formatDate(violation.timestamp)}</time></dd>
        </div>
        <div>
          <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Location · latitude, longitude</dt>
          <dd className="mt-1 font-mono text-xs tabular-nums text-slate-700">{violation.latitude.toFixed(6)}, {violation.longitude.toFixed(6)}</dd>
        </div>
      </dl>
    </li>
  );
}

export function ViolationHistoryPage() {
  const [vehicleInput, setVehicleInput] = useState("");
  const [geofenceInput, setGeofenceInput] = useState("");
  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const [filters, setFilters] = useState<HistoryFilters>({});
  const [requestedLimit, setRequestedLimit] = useState(PAGE_SIZE);
  const [filterError, setFilterError] = useState("");

  const vehiclesQuery = useQuery({ queryKey: ["vehicles"], queryFn: () => api.listVehicles() });
  const geofencesQuery = useQuery({ queryKey: ["geofences", ""], queryFn: () => api.listGeofences() });
  const historyParams: ViolationHistoryParams = { ...filters, limit: requestedLimit };
  const historyQuery = useQuery({
    queryKey: ["violation-history", filters, requestedLimit],
    queryFn: () => api.violationHistory(historyParams),
    placeholderData: (previousData) => previousData,
  });
  const history = historyQuery.data;
  const violations = history?.violations ?? [];
  const totalCount = history?.total_count ?? 0;
  const cappedCount = Math.min(totalCount, MAX_RESULTS);
  const canLoadMore = violations.length < cappedCount && requestedLimit < MAX_RESULTS;
  const nextLimit = Math.min(requestedLimit + PAGE_SIZE, MAX_RESULTS);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilterError("");
    const start = toRfc3339(startInput, "start");
    const end = toRfc3339(endInput, "end");
    if (start.error || end.error) {
      setFilterError(start.error ?? end.error ?? "Enter valid date and time values.");
      return;
    }
    if (start.value && end.value && new Date(start.value).getTime() > new Date(end.value).getTime()) {
      setFilterError("Start date must be earlier than or equal to end date.");
      return;
    }

    setFilters({
      ...(vehicleInput ? { vehicle_id: vehicleInput } : {}),
      ...(geofenceInput ? { geofence_id: geofenceInput } : {}),
      ...(start.value ? { start_date: start.value } : {}),
      ...(end.value ? { end_date: end.value } : {}),
    });
    setRequestedLimit(PAGE_SIZE);
  }

  function resetFilters() {
    setVehicleInput("");
    setGeofenceInput("");
    setStartInput("");
    setEndInput("");
    setFilters({});
    setRequestedLimit(PAGE_SIZE);
    setFilterError("");
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Audit trail</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Violation history</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Review persisted geofence entry and exit events, newest first.</p>
        </div>
        {history && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
            <span className="text-xs text-slate-500">Matching events</span>
            <span className="ml-2 text-sm font-semibold text-slate-900">{totalCount.toLocaleString()}</span>
          </div>
        )}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Filter history</h2>
            <p className="mt-0.5 text-xs text-slate-500">Dates are entered in local time and sent to the API as RFC3339 timestamps.</p>
          </div>
          <button className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50" onClick={resetFilters} type="button">Reset filters</button>
        </div>
        <form className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" onSubmit={applyFilters}>
          <label>
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Vehicle</span>
            <SearchableSelect emptyMessage="No vehicles match that number or driver name." emptySelectionLabel="All vehicles" getLabel={vehicleLabel} getSearchText={vehicleSearchText} getValue={vehicleValue} label="Filter by vehicle" onChange={setVehicleInput} options={vehiclesQuery.data?.vehicles ?? []} placeholder="Search vehicles…" value={vehicleInput} />
            {vehiclesQuery.isError && <span className="mt-1 block text-[10px] text-rose-700">Vehicle options could not be loaded.</span>}
          </label>
          <label>
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Geofence</span>
            <SearchableSelect emptyMessage="No geofences match that name or category." emptySelectionLabel="All geofences" getLabel={geofenceLabel} getSearchText={geofenceSearchText} getValue={geofenceValue} label="Filter by geofence" onChange={setGeofenceInput} options={geofencesQuery.data?.geofences ?? []} placeholder="Search geofences…" value={geofenceInput} />
            {geofencesQuery.isError && <span className="mt-1 block text-[10px] text-rose-700">Geofence options could not be loaded.</span>}
          </label>
          <label>
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Start date and time</span>
            <input className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" onChange={(event) => setStartInput(event.target.value)} type="datetime-local" value={startInput} />
          </label>
          <label>
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">End date and time</span>
            <input className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" onChange={(event) => setEndInput(event.target.value)} type="datetime-local" value={endInput} />
          </label>
          <div className="sm:col-span-2 xl:col-span-4">
            {filterError && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800" role="alert">{filterError}</p>}
            <button className="mt-1 w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:ring-offset-2 sm:w-auto sm:min-w-40" type="submit">Apply filters</button>
          </div>
        </form>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Events</h2>
            {history && (
              <p className="mt-0.5 text-xs text-slate-500">
                Showing {violations.length.toLocaleString()} of {totalCount.toLocaleString()} matching event(s)
                {historyQuery.isPlaceholderData ? " · Updating results…" : ""}
              </p>
            )}
            {history && canLoadMore && <p className="mt-1 text-[10px] text-slate-400">The API has no offset, so loading more requests a larger newest-first result set.</p>}
          </div>
          {historyQuery.isFetching && history && <span className="text-[11px] font-medium text-blue-700">Updating…</span>}
        </div>

        {historyQuery.isPending && <LoadingState title="Loading violation history" message="Fetching the newest matching events…" />}
        {historyQuery.isError && (
          <ErrorState title="Could not load violation history" message={historyQuery.error instanceof Error ? historyQuery.error.message : "Try again in a moment."} onRetry={() => void historyQuery.refetch()} />
        )}
        {historyQuery.isSuccess && !historyQuery.isFetching && violations.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center">
            <p className="text-sm font-medium text-slate-700">No violation events found</p>
            <p className="mt-1 text-xs text-slate-500">Try changing the filters or check back after vehicles report locations.</p>
          </div>
        )}
        {historyQuery.isSuccess && violations.length > 0 && (
          <ol className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {violations.map((violation) => <ViolationCard key={violation.id} violation={violation} />)}
          </ol>
        )}

        {history && canLoadMore && (
          <div className="flex justify-center pt-1">
            <button
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={historyQuery.isFetching}
              onClick={() => setRequestedLimit(nextLimit)}
              type="button"
            >
              {historyQuery.isFetching ? "Loading more…" : `Load ${nextLimit - requestedLimit} more`}
            </button>
          </div>
        )}
        {history && totalCount > MAX_RESULTS && requestedLimit >= MAX_RESULTS && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900" role="status">
            The API can return at most {MAX_RESULTS} records and does not support an offset parameter. Showing the newest {MAX_RESULTS.toLocaleString()} of {totalCount.toLocaleString()} matching events; older matches cannot be loaded through the current API contract.
          </p>
        )}
      </section>
    </div>
  );
}
