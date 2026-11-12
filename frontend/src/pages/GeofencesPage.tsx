import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleMarker, MapContainer, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { api } from "../lib/api";
import { ErrorState, LoadingState } from "../components/PageState";
import { updateGeofenceCaches } from "../lib/queryCacheWrites.mjs";
import type { Coordinate, CreateGeofenceRequest, Geofence, GeofenceCategory } from "../types/api";

const categories: { value: GeofenceCategory; label: string; color: string }[] = [
  { value: "delivery_zone", label: "Delivery zone", color: "#0284c7" },
  { value: "restricted_zone", label: "Restricted zone", color: "#e11d48" },
  { value: "toll_zone", label: "Toll zone", color: "#d97706" },
  { value: "customer_area", label: "Customer area", color: "#16a34a" },
];

const fallbackColors = ["#4f46e5", "#0891b2", "#c026d3", "#65a30d"];

function categoryLabel(category: string): string {
  return categories.find((option) => option.value === category)?.label ?? category;
}

function closePolygon(points: Coordinate[]): Coordinate[] {
  if (points.length === 0) return [];
  const first = points[0];
  const last = points[points.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return points;
  return [...points, [first[0], first[1]]];
}

function validatePolygon(points: Coordinate[]): string | null {
  const uniquePoints = new Set(points.map(([latitude, longitude]) => `${latitude},${longitude}`));
  if (uniquePoints.size < 3) return "Add at least three distinct map points to form a polygon.";
  for (const [latitude, longitude] of points) {
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      return "Every latitude must be between -90 and 90.";
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return "Every longitude must be between -180 and 180.";
    }
  }
  return null;
}

function MapClickLayer({
  disabled,
  onAdd,
  onCoordinate,
}: {
  disabled: boolean;
  onAdd: (point: Coordinate) => void;
  onCoordinate: (point: Coordinate) => void;
}) {
  useMapEvents({
    click(event) {
      const point: Coordinate = [event.latlng.lat, event.latlng.lng];
      onCoordinate(point);
      if (!disabled) onAdd(point);
    },
  });
  return null;
}

function FitGeofences({ geofences }: { geofences: Geofence[] }) {
  const map = useMap();
  useEffect(() => {
    const positions = geofences.flatMap((geofence) => geofence.coordinates);
    if (positions.length > 0) map.fitBounds(positions, { padding: [28, 28], maxZoom: 13 });
  }, [geofences, map]);
  return null;
}

function FocusGeofence({ geofence }: { geofence?: Geofence }) {
  const map = useMap();
  useEffect(() => {
    if (geofence) map.fitBounds(geofence.coordinates, { padding: [40, 40], maxZoom: 15 });
  }, [geofence, map]);
  return null;
}

function GeofenceMap({
  geofences,
  draft,
  finished,
  selectedGeofenceId,
  selectedCoordinate,
  onAdd,
  onCoordinate,
  onSelectGeofence,
}: {
  geofences: Geofence[];
  draft: Coordinate[];
  finished: boolean;
  selectedGeofenceId: string;
  selectedCoordinate: Coordinate | null;
  onAdd: (point: Coordinate) => void;
  onCoordinate: (point: Coordinate) => void;
  onSelectGeofence: (id: string) => void;
}) {
  const draftPolygon = draft.length >= 3 ? closePolygon(draft) : [];

  return (
    <div className="relative isolate h-[390px] overflow-hidden rounded-2xl sm:h-[470px]">
      <MapContainer className="h-full w-full" center={[20.5937, 78.9629]} zoom={4} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitGeofences geofences={geofences} />
        <FocusGeofence geofence={geofences.find((geofence) => geofence.id === selectedGeofenceId)} />
        {geofences.map((geofence, index) => {
          const color = categories.find((option) => option.value === geofence.category)?.color ?? fallbackColors[index % fallbackColors.length];
          const selected = geofence.id === selectedGeofenceId;
          return (
            <Polygon
              bubblingMouseEvents={false}
              eventHandlers={{
                click: (event) => {
                  event.originalEvent.stopPropagation();
                  onSelectGeofence(geofence.id);
                  onCoordinate([event.latlng.lat, event.latlng.lng]);
                },
              }}
              key={geofence.id}
              positions={geofence.coordinates}
              pathOptions={{ color: selected ? "#1d4ed8" : color, fillColor: color, fillOpacity: selected ? 0.3 : 0.16, weight: selected ? 4 : 2 }}
            >
              <Popup maxWidth={240}>
                <strong>{geofence.name}</strong>
                <br />
                {categoryLabel(geofence.category)}
                {selectedCoordinate && (
                  <div className="map-popup-coordinates">
                    <br />Latitude: {selectedCoordinate[0].toFixed(6)}
                    <br />Longitude: {selectedCoordinate[1].toFixed(6)}
                  </div>
                )}
              </Popup>
            </Polygon>
          );
        })}
        {draft.length >= 2 && <Polyline positions={draft} pathOptions={{ color: "#1d4ed8", dashArray: "6 6", weight: 3 }} />}
        {draftPolygon.length > 0 && <Polygon positions={draftPolygon} pathOptions={{ color: "#2563eb", fillColor: "#60a5fa", fillOpacity: 0.22, weight: 2 }} />}
        {draft.map((point, index) => (
          <CircleMarker
            key={`${point[0]}-${point[1]}-${index}`}
            center={point}
            radius={index === 0 ? 6 : 5}
            pathOptions={{ color: "white", weight: 2, fillColor: "#1d4ed8", fillOpacity: 1 }}
          />
        ))}
        {selectedCoordinate && (
          <CircleMarker
            bubblingMouseEvents={false}
            center={selectedCoordinate}
            eventHandlers={{ click: (event) => event.originalEvent.stopPropagation() }}
            pathOptions={{ color: "white", weight: 2, fillColor: "#0f172a", fillOpacity: 1 }}
            radius={6}
          >
            <Tooltip className="map-coordinate-tooltip" direction="top" permanent>
              Latitude: {selectedCoordinate[0].toFixed(6)}
              <br />
              Longitude: {selectedCoordinate[1].toFixed(6)}
            </Tooltip>
          </CircleMarker>
        )}
        <MapClickLayer disabled={finished} onAdd={onAdd} onCoordinate={onCoordinate} />
      </MapContainer>
      <div className="pointer-events-none absolute left-3 top-3 z-[500] rounded-xl border border-white/80 bg-white/95 px-3 py-2 text-xs font-medium text-slate-700 shadow-md backdrop-blur">
        {finished ? "Polygon closed · undo or reset to edit" : "Click the map to add polygon points"}
      </div>
    </div>
  );
}

export function GeofencesPage() {
  const queryClient = useQueryClient();
  const [categoryFilter, setCategoryFilter] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<GeofenceCategory | "">("");
  const [points, setPoints] = useState<Coordinate[]>([]);
  const [selectedGeofenceId, setSelectedGeofenceId] = useState("");
  const [selectedCoordinate, setSelectedCoordinate] = useState<Coordinate | null>(null);
  const [finished, setFinished] = useState(false);
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const geofencesQuery = useQuery({
    queryKey: ["geofences", categoryFilter],
    queryFn: () => api.listGeofences(categoryFilter || undefined),
  });
  const geofences = geofencesQuery.data?.geofences ?? [];

  useEffect(() => {
    if (selectedGeofenceId && !geofences.some((geofence) => geofence.id === selectedGeofenceId)) {
      setSelectedGeofenceId("");
    }
  }, [geofences, selectedGeofenceId]);

  const createGeofence = useMutation({
    mutationFn: (request: CreateGeofenceRequest) => api.createGeofence(request),
    onSuccess: async (created) => {
      setSuccessMessage(`${created.name} was created successfully.`);
      setFormError("");
      setName("");
      setDescription("");
      setCategory("");
      setPoints([]);
      setFinished(false);
      await updateGeofenceCaches(queryClient, created);
    },
    onError: (error) => {
      setSuccessMessage("");
      setFormError(error instanceof Error ? error.message : "Could not create the geofence.");
    },
  });

  const polygonError = useMemo(() => (points.length > 0 ? validatePolygon(points) : null), [points]);
  const readyToFinish = !polygonError && points.length >= 3;

  function addPoint(point: Coordinate) {
    setSuccessMessage("");
    setFormError("");
    setPoints((current) => [...current, point]);
  }

  function undoPoint() {
    setPoints((current) => current.slice(0, -1));
    setFinished(false);
    setSuccessMessage("");
  }

  function resetPolygon() {
    setPoints([]);
    setFinished(false);
    setFormError("");
    setSuccessMessage("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSuccessMessage("");
    if (!name.trim()) {
      setFormError("Enter a name for this geofence.");
      return;
    }
    if (!category) {
      setFormError("Choose a geofence category.");
      return;
    }
    const validationError = validatePolygon(points);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    if (!finished) {
      setFormError("Close the polygon on the map before creating the geofence.");
      return;
    }

    const request: CreateGeofenceRequest = {
      name: name.trim(),
      description: description.trim(),
      category,
      coordinates: closePolygon(points),
    };
    createGeofence.mutate(request);
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Geofence management</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Geofences</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Draw monitored areas on the map and manage their category and details.</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <span className="text-xs text-slate-500">Shown on map</span>
          <span className="ml-2 text-sm font-semibold text-slate-900">{geofencesQuery.isSuccess ? geofences.length : "—"}</span>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.75fr)]">
        <div className="space-y-5">
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-1">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Boundary map</h2>
                <p className="mt-0.5 text-xs text-slate-500">Existing areas and your new polygon preview</p>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> New boundary
              </div>
            </div>
            <GeofenceMap
              geofences={geofences}
              draft={points}
              finished={finished}
              onAdd={addPoint}
              onCoordinate={setSelectedCoordinate}
              onSelectGeofence={(id) => setSelectedGeofenceId(id)}
              selectedCoordinate={selectedCoordinate}
              selectedGeofenceId={selectedGeofenceId}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1 pt-3 text-xs text-slate-500">
              <span>Map coordinates are captured as latitude, longitude.</span>
              <span>© OpenStreetMap contributors</span>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Saved geofences</h2>
                <p className="mt-0.5 text-xs text-slate-500">Browse the current geofence list and filter by category.</p>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                <span>Category</span>
                <select
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  value={categoryFilter}
                >
                  <option value="">All categories</option>
                  {categories.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
            </div>

            <div className="mt-4">
              {geofencesQuery.isPending && <LoadingState title="Loading geofences" message="Fetching saved boundaries…" />}
              {geofencesQuery.isError && (
                <ErrorState
                  title="Could not load geofences"
                  message={geofencesQuery.error instanceof Error ? geofencesQuery.error.message : "Try again in a moment."}
                  onRetry={() => void geofencesQuery.refetch()}
                />
              )}
              {geofencesQuery.isSuccess && geofences.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
                  <p className="text-sm font-medium text-slate-700">No geofences found</p>
                  <p className="mt-1 text-xs text-slate-500">Try another category or draw your first boundary.</p>
                </div>
              )}
              {geofencesQuery.isSuccess && geofences.length > 0 && (
                <ul className="divide-y divide-slate-100">
                  {geofences.map((geofence, index) => {
                    const color = categories.find((option) => option.value === geofence.category)?.color ?? fallbackColors[index % fallbackColors.length];
                    return (
                      <li className="py-1 first:pt-0 last:pb-0" key={geofence.id}>
                        <button
                          aria-pressed={selectedGeofenceId === geofence.id}
                          className={"flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition " + (selectedGeofenceId === geofence.id ? "bg-blue-50 ring-1 ring-blue-200" : "hover:bg-slate-50")}
                          onClick={() => setSelectedGeofenceId(geofence.id)}
                          type="button"
                        >
                          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="truncate text-sm font-semibold text-slate-900">{geofence.name}</p>
                              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{categoryLabel(geofence.category)}</span>
                            </div>
                            <p className="mt-1 truncate text-xs text-slate-500">{geofence.description || "No description"}</p>
                            <p className="mt-1 text-[10px] text-slate-400">{geofence.coordinates.length - 1} polygon vertices · {geofence.id}</p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">New boundary</p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">Create a geofence</h2>
            </div>
            <span className="rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700">{points.length} points</span>
          </div>
          <form className="mt-5 space-y-4" onSubmit={submit}>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="geofence-name">Name</label>
              <input autoComplete="off" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100" id="geofence-name" maxLength={120} onChange={(event) => setName(event.target.value)} placeholder="e.g. Downtown delivery zone" required value={name} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="geofence-description">Description <span className="font-normal text-slate-400">(optional)</span></label>
              <textarea className="min-h-20 w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100" id="geofence-description" onChange={(event) => setDescription(event.target.value)} placeholder="What is this area used for?" rows={3} value={description} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="geofence-category">Category</label>
              <select className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100" id="geofence-category" onChange={(event) => setCategory(event.target.value as GeofenceCategory | "")} required value={category}>
                <option disabled value="">Select a category</option>
                {categories.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-800">Polygon points</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Add at least three unique vertices.</p>
                </div>
                <div className="flex gap-1.5">
                  <button className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-40" disabled={points.length === 0 || createGeofence.isPending} onClick={undoPoint} type="button">Undo</button>
                  <button className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-40" disabled={points.length === 0 || createGeofence.isPending} onClick={resetPolygon} type="button">Reset</button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">{points.length >= 3 ? "Ready to close" : `${Math.max(0, 3 - new Set(points.map(([lat, lng]) => `${lat},${lng}`)).size)} more unique point(s) needed`}</span>
                <button
                  className="rounded-lg bg-blue-100 px-3 py-1.5 text-[11px] font-semibold text-blue-800 transition hover:bg-blue-200 disabled:cursor-not-allowed disabled:opacity-45"
                  disabled={!readyToFinish || finished || createGeofence.isPending}
                  onClick={() => { setFinished(true); setFormError(""); }}
                  type="button"
                >
                  Close polygon
                </button>
              </div>
              {polygonError && points.length > 0 && <p className="mt-2 text-[11px] text-rose-700">{polygonError}</p>}
              {points.length > 0 && (
                <ol className="mt-3 max-h-28 space-y-1 overflow-y-auto border-t border-slate-200 pt-2 text-[10px] tabular-nums text-slate-500">
                  {points.map(([latitude, longitude], index) => (
                    <li className="flex justify-between gap-3" key={`${latitude}-${longitude}-${index}`}>
                      <span>Point {index + 1}</span><span>[{latitude.toFixed(6)}, {longitude.toFixed(6)}]</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {formError && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800" role="alert">{formError}</p>}
            {successMessage && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800" role="status">{successMessage}</p>}
            {createGeofence.isPending && <LoadingState title="Creating geofence" message="Saving the polygon…" />}
            <button className="w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300" disabled={createGeofence.isPending} type="submit">
              {createGeofence.isPending ? "Creating…" : "Create geofence"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
