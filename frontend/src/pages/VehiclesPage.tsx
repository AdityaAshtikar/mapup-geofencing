import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleMarker, MapContainer, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { api } from "../lib/api";
import { ErrorState, LoadingState } from "../components/PageState";
import { SearchableSelect } from "../components/SearchableSelect";
import { isFutureLocationTimestamp, resetLocationFormOnVehicleSwitch } from "../lib/vehicleLocationForm.mjs";
import { handleVehicleLocationSyncMessage } from "../lib/vehicleLocationSync.mjs";
import type {
  Coordinate,
  Geofence,
  GeofenceCategory,
  RegisterVehicleRequest,
  UpdateVehicleLocationRequest,
  UpdateVehicleLocationResponse,
  Vehicle,
  VehicleLocationResponse,
} from "../types/api";

const categoryStyles: Record<GeofenceCategory, { label: string; color: string }> = {
  delivery_zone: { label: "Delivery zone", color: "#0284c7" },
  restricted_zone: { label: "Restricted zone", color: "#e11d48" },
  toll_zone: { label: "Toll zone", color: "#d97706" },
  customer_area: { label: "Customer area", color: "#16a34a" },
};

const vehicleColors = ["#2563eb", "#7c3aed", "#0891b2", "#ea580c", "#16a34a", "#db2777"];
const vehicleLabel = (vehicle: Vehicle) => `${vehicle.vehicle_number} · ${vehicle.driver_name}`;
const vehicleSearchText = (vehicle: Vehicle) => `${vehicle.vehicle_number} ${vehicle.driver_name}`;
const vehicleValue = (vehicle: Vehicle) => vehicle.id;

const LOCATION_UPDATE_STORAGE_KEY = "mapup.vehicleLocationUpdated";
const LOCATION_SYNC_SOURCE_ID = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function announceLocationUpdate(vehicleId: string) {
  const message = { type: "vehicle-location-updated", vehicleId, sourceId: LOCATION_SYNC_SOURCE_ID, eventId: `${Date.now()}-${Math.random()}` };
  try {
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel("mapup-vehicle-locations");
      channel.postMessage(message);
      channel.close();
      return;
    }
  } catch {
    // Use the storage event fallback if BroadcastChannel is blocked.
  }
  try { localStorage.setItem(LOCATION_UPDATE_STORAGE_KEY, JSON.stringify(message)); } catch { /* Cross-tab sync is best effort. */ }
}

function localDateTimeValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

function shortId(value: string): string {
  return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-5)}` : value;
}

function FitVehiclesMap({
  geofences,
  locations,
}: {
  geofences: Geofence[];
  locations: VehicleLocationResponse[];
}) {
  const map = useMap();
  const hasFitInitialBounds = useRef(false);

  useEffect(() => {
    if (hasFitInitialBounds.current) return;
    const points: Coordinate[] = [
      ...geofences.flatMap((geofence) => geofence.coordinates),
      ...locations.flatMap((location) => {
        const point = location.current_location;
        return point ? [[point.latitude, point.longitude] as Coordinate] : [];
      }),
    ];
    if (points.length > 0) {
      hasFitInitialBounds.current = true;
      map.fitBounds(points, { padding: [32, 32], maxZoom: 13 });
    }
  }, [geofences, locations, map]);

  return null;
}

function FocusVehicle({
  vehicleId,
  locations,
}: {
  vehicleId: string;
  locations: VehicleLocationResponse[];
}) {
  const map = useMap();
  const selectedLocation = locations.find((location) => location.vehicle_id === vehicleId)?.current_location;

  useEffect(() => {
    if (selectedLocation) {
      map.flyTo([selectedLocation.latitude, selectedLocation.longitude], Math.max(map.getZoom(), 15), { duration: 0.45 });
    }
  }, [map, selectedLocation?.latitude, selectedLocation?.longitude, vehicleId]);

  return null;
}

function VehicleMapClickLayer({ onSelectLocation }: { onSelectLocation: (point: Coordinate) => void }) {
  useMapEvents({
    click(event) {
      onSelectLocation([event.latlng.lat, event.latlng.lng]);
    },
  });
  return null;
}

function VehicleMap({
  geofences,
  locations,
  vehicles,
  selectedVehicleId,
  selectedCoordinate,
  proposedLocation,
  onSelectVehicle,
  onSelectLocation,
}: {
  geofences: Geofence[];
  locations: VehicleLocationResponse[];
  vehicles: Vehicle[];
  selectedVehicleId: string;
  selectedCoordinate: Coordinate | null;
  proposedLocation: Coordinate | null;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectLocation: (point: Coordinate) => void;
}) {
  return (
    <div className="relative isolate h-[360px] overflow-hidden rounded-2xl sm:h-[460px]">
      <MapContainer className="h-full w-full" center={[20.5937, 78.9629]} zoom={4} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitVehiclesMap geofences={geofences} locations={locations} />
        <FocusVehicle vehicleId={selectedVehicleId} locations={locations} />
        {geofences.map((geofence) => {
          const color = categoryStyles[geofence.category]?.color ?? "#64748b";
          return (
            <Polygon
              bubblingMouseEvents={false}
              eventHandlers={{
                click: (event) => {
                  event.originalEvent.stopPropagation();
                  const point: Coordinate = [event.latlng.lat, event.latlng.lng];
                  onSelectLocation(point);
                },
              }}
              key={geofence.id}
              positions={geofence.coordinates}
              pathOptions={{ color, fillColor: color, fillOpacity: 0.12, weight: 2 }}
            >
              <Popup>
                <strong>{geofence.name}</strong>
                <br />
                {categoryStyles[geofence.category]?.label ?? geofence.category}
        {selectedCoordinate && !proposedLocation && (
                  <div className="map-popup-coordinates">
                    <br />Latitude: {selectedCoordinate[0].toFixed(6)}
                    <br />Longitude: {selectedCoordinate[1].toFixed(6)}
                  </div>
                )}
              </Popup>
            </Polygon>
          );
        })}
        {locations.map((location, index) => {
          if (!location.current_location) return null;
          const isSelected = location.vehicle_id === selectedVehicleId;
          const color = vehicleColors[index % vehicleColors.length];
          const position: Coordinate = [location.current_location.latitude, location.current_location.longitude];
          const vehicle = vehicles.find((item) => item.id === location.vehicle_id);
          return (
            <CircleMarker
              bubblingMouseEvents={false}
              center={position}
              eventHandlers={{
                click: (event) => {
                  event.originalEvent.stopPropagation();
                  onSelectVehicle(location.vehicle_id);
                },
              }}
              key={location.vehicle_id}
              pathOptions={{ color: "white", weight: isSelected ? 3 : 2, fillColor: color, fillOpacity: 1 }}
              radius={isSelected ? 10 : 8}
            >
              <Popup>
                <strong>{location.vehicle_number}</strong>
                <br />
                {vehicle?.driver_name ?? "Driver information unavailable"}
                <div className="map-popup-coordinates">
                  <br />Latitude: {location.current_location.latitude.toFixed(6)}
                  <br />Longitude: {location.current_location.longitude.toFixed(6)}
                </div>
                <br />
                {location.current_geofences.length === 0
                  ? "Outside all geofences"
                  : `Inside ${location.current_geofences.length} geofence(s)`}
              </Popup>
            </CircleMarker>
          );
        })}
        {proposedLocation && (() => {
          const origin = locations.find((location) => location.vehicle_id === selectedVehicleId)?.current_location;
          return <>
            {origin && <Polyline positions={[[origin.latitude, origin.longitude], proposedLocation]} pathOptions={{ color: "#0f172a", dashArray: "6 8", weight: 3 }} />}
            <CircleMarker center={proposedLocation} pathOptions={{ color: "white", weight: 3, fillColor: "#06b6d4", fillOpacity: 1 }} radius={9}>
              <Tooltip direction="top" permanent>Proposed location</Tooltip>
            </CircleMarker>
          </>;
        })()}
        {selectedCoordinate && !proposedLocation && (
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
        <VehicleMapClickLayer onSelectLocation={onSelectLocation} />
      </MapContainer>
      <div className="pointer-events-none absolute left-3 top-3 z-[500] rounded-xl border border-white/80 bg-white/95 px-3 py-2 text-xs font-medium text-slate-700 shadow-md backdrop-blur">
        Vehicle points are latitude, longitude
      </div>
    </div>
  );
}

function MembershipList({
  memberships,
  emptyMessage,
}: {
  memberships: { geofence_id: string; geofence_name: string; category?: GeofenceCategory }[];
  emptyMessage: string;
}) {
  if (memberships.length === 0) {
    return <p className="text-xs text-slate-500">{emptyMessage}</p>;
  }
  return (
    <ul className="mt-2 space-y-1.5">
      {memberships.map((membership) => (
        <li className="flex min-w-0 items-center justify-between gap-2 text-xs" key={membership.geofence_id}>
          <span className="truncate font-medium text-slate-800">{membership.geofence_name}</span>
          {membership.category && (
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
              {categoryStyles[membership.category]?.label ?? membership.category}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function VehiclesPage() {
  const queryClient = useQueryClient();
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [driverName, setDriverName] = useState("");
  const [vehicleType, setVehicleType] = useState("");
  const [phone, setPhone] = useState("");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [timestamp, setTimestamp] = useState(() => localDateTimeValue(new Date()));
  const [timestampMaximum, setTimestampMaximum] = useState(() => localDateTimeValue(new Date()));
  const [registrationError, setRegistrationError] = useState("");
  const [locationError, setLocationError] = useState("");
  const [registeredMessage, setRegisteredMessage] = useState("");
  const [locationUpdate, setLocationUpdate] = useState<UpdateVehicleLocationResponse | null>(null);
  const [proposedLocation, setProposedLocation] = useState<{ vehicleId: string; point: Coordinate } | null>(null);

  useEffect(() => {
    const receiveUpdate = (message: { type?: string; vehicleId?: string; sourceId?: string } | null | undefined) => {
      handleVehicleLocationSyncMessage(message, LOCATION_SYNC_SOURCE_ID, (vehicleId) => {
        void queryClient.invalidateQueries({ queryKey: ["vehicle-location", vehicleId] });
      });
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LOCATION_UPDATE_STORAGE_KEY || !event.newValue) return;
      try {
        receiveUpdate(JSON.parse(event.newValue) as { type?: string; vehicleId?: string; sourceId?: string });
      } catch { /* Ignore malformed cross-tab messages. */ }
    };
    let channel: BroadcastChannel | null = null;
    try {
      if ("BroadcastChannel" in window) {
        channel = new BroadcastChannel("mapup-vehicle-locations");
        channel.onmessage = (event: MessageEvent<{ type?: string; vehicleId?: string; sourceId?: string }>) => {
          receiveUpdate(event.data);
        };
      }
    } catch { channel = null; }
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      if (channel) { channel.onmessage = null; channel.close(); }
    };
  }, [queryClient]);

  const vehiclesQuery = useQuery({
    queryKey: ["vehicles"],
    queryFn: () => api.listVehicles(),
  });
  const vehicles = vehiclesQuery.data?.vehicles ?? [];
  const effectiveSelectedId = selectedVehicleId ?? vehicles[0]?.id ?? "";
  const geofencesQuery = useQuery({
    queryKey: ["geofences", ""],
    queryFn: () => api.listGeofences(),
  });
  const geofences = geofencesQuery.data?.geofences ?? [];
  const locationQueries = useQueries({
    queries: vehicles.map((vehicle) => ({
      queryKey: ["vehicle-location", vehicle.id],
      queryFn: () => api.getVehicleLocation(vehicle.id),
      staleTime: 15_000,
    })),
  });
  const vehicleLocations = locationQueries.flatMap((query) => (query.data ? [query.data] : []));
  const selectedVehicle = vehicles.find((vehicle) => vehicle.id === effectiveSelectedId);
  const selectedLocationQuery = locationQueries[vehicles.findIndex((vehicle) => vehicle.id === effectiveSelectedId)];
  const selectedLocation = selectedLocationQuery?.data;
  const timestampIsFuture = isFutureLocationTimestamp(timestamp);
  const parsedLatitude = Number(latitude);
  const parsedLongitude = Number(longitude);
  const selectedCoordinate: Coordinate | null = latitude.trim() !== ""
    && longitude.trim() !== ""
    && Number.isFinite(parsedLatitude)
    && parsedLatitude >= -90
    && parsedLatitude <= 90
    && Number.isFinite(parsedLongitude)
    && parsedLongitude >= -180
    && parsedLongitude <= 180
    ? [parsedLatitude, parsedLongitude]
    : null;

  const registerVehicle = useMutation({
    mutationFn: (request: RegisterVehicleRequest) => api.registerVehicle(request),
    onSuccess: async (created) => {
      setRegisteredMessage(`${created.vehicle_number} was registered successfully.`);
      setRegistrationError("");
      setVehicleNumber("");
      setDriverName("");
      setVehicleType("");
      setPhone("");
      setSelectedVehicleId(created.id);
      await queryClient.invalidateQueries({ queryKey: ["vehicles"] });
    },
    onError: (error) => {
      setRegisteredMessage("");
      setRegistrationError(error instanceof Error ? error.message : "Could not register the vehicle.");
    },
  });

  const updateLocation = useMutation({
    mutationFn: (request: UpdateVehicleLocationRequest) => api.updateVehicleLocation(request),
    onSuccess: async (result, request) => {
      setLocationUpdate(result);
      setLocationError("");
      setProposedLocation(null);
      setLatitude("");
      setLongitude("");
      const currentLocalTime = localDateTimeValue(new Date());
      setTimestamp(currentLocalTime);
      setTimestampMaximum(currentLocalTime);
      queryClient.setQueryData<VehicleLocationResponse>(["vehicle-location", result.vehicle_id], (previous) => ({
        vehicle_id: result.vehicle_id,
        vehicle_number: previous?.vehicle_number ?? vehicles.find((vehicle) => vehicle.id === result.vehicle_id)?.vehicle_number ?? "",
        current_location: { latitude: request.latitude, longitude: request.longitude, timestamp: request.timestamp },
        current_geofences: result.current_geofences.map((membership) => ({
          ...membership,
          category: geofences.find((geofence) => geofence.id === membership.geofence_id)?.category ?? "delivery_zone",
        })),
        time_ns: result.time_ns,
      }));
      announceLocationUpdate(result.vehicle_id);
      await queryClient.invalidateQueries({ queryKey: ["vehicle-location", result.vehicle_id] });
    },
    onError: (error) => {
      setLocationUpdate(null);
      setLocationError(error instanceof Error ? error.message : "Could not update the vehicle location.");
    },
  });

  const locationLoading = locationQueries.some((query) => query.isPending);
  const locationLoadError = locationQueries.some((query) => query.isError);
  useEffect(() => {
    if (effectiveSelectedId && effectiveSelectedId !== selectedVehicleId && !selectedVehicleId) {
      setSelectedVehicleId(effectiveSelectedId);
    }
  }, [effectiveSelectedId, selectedVehicleId]);

  function switchSelectedVehicle(vehicleId: string) {
    if (updateLocation.isPending || vehicleId === effectiveSelectedId) return;
    const reset = resetLocationFormOnVehicleSwitch(effectiveSelectedId, vehicleId, localDateTimeValue(new Date()));
    setSelectedVehicleId(vehicleId);
    if (!reset) return;
    setLatitude(reset.latitude);
    setLongitude(reset.longitude);
    setTimestamp(reset.timestamp);
    setTimestampMaximum(reset.timestamp);
    setProposedLocation(reset.proposedLocation);
    setLocationUpdate(reset.locationUpdate);
    setLocationError(reset.locationError);
  }

  function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRegistrationError("");
    setRegisteredMessage("");
    const request: RegisterVehicleRequest = {
      vehicle_number: vehicleNumber.trim(),
      driver_name: driverName.trim(),
      vehicle_type: vehicleType.trim(),
      phone: phone.trim(),
    };
    if (!request.vehicle_number || !request.driver_name || !request.vehicle_type || !request.phone) {
      setRegistrationError("Fill in all four vehicle details before registering.");
      return;
    }
    registerVehicle.mutate(request);
  }

  function submitLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocationError("");
    setLocationUpdate(null);
    if (!effectiveSelectedId) {
      setLocationError("Register a vehicle before submitting a location update.");
      return;
    }
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (latitude.trim() === "" || !Number.isFinite(lat) || lat < -90 || lat > 90) {
      setLocationError("Latitude must be a number between -90 and 90.");
      return;
    }
    if (longitude.trim() === "" || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setLocationError("Longitude must be a number between -180 and 180.");
      return;
    }
    const parsedTimestamp = new Date(timestamp);
    if (!timestamp || Number.isNaN(parsedTimestamp.getTime())) {
      setLocationError("Enter a valid date and time.");
      return;
    }
    if (isFutureLocationTimestamp(timestamp)) return;

    updateLocation.mutate({
      vehicle_id: effectiveSelectedId,
      latitude: lat,
      longitude: lng,
      timestamp: parsedTimestamp.toISOString(),
    });
  }

  function useSelectedCurrentLocation() {
    const current = selectedLocation?.current_location;
    if (!current) return;
    setLatitude(String(current.latitude));
    setLongitude(String(current.longitude));
    const currentLocalTime = localDateTimeValue(new Date());
    setTimestamp(currentLocalTime);
    setTimestampMaximum(currentLocalTime);
    setLocationError("");
  }

  function selectMapLocation(point: Coordinate) {
    if (!effectiveSelectedId) return;
    setLatitude(String(point[0]));
    setLongitude(String(point[1]));
    setProposedLocation({ vehicleId: effectiveSelectedId, point });
    setLocationError("");
    setLocationUpdate(null);
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Fleet management</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Vehicles</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Register vehicles, submit GPS updates, and see their latest position against your geofences.</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <span className="text-xs text-slate-500">Registered</span>
          <span className="ml-2 text-sm font-semibold text-slate-900">{vehiclesQuery.isSuccess ? vehicles.length : "—"}</span>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Fleet</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">Register a vehicle</h2>
            <p className="mt-1 text-xs text-slate-500">Add the registration and contact details for a vehicle.</p>
          </div>
          <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={submitRegistration}>
            <Field label="Vehicle number" value={vehicleNumber} onChange={setVehicleNumber} placeholder="e.g. KA-01-AB-1234" autoComplete="off" />
            <Field label="Driver name" value={driverName} onChange={setDriverName} placeholder="Driver's full name" autoComplete="name" />
            <Field label="Vehicle type" value={vehicleType} onChange={setVehicleType} placeholder="Truck, van, car…" />
            <Field label="Phone number" value={phone} onChange={setPhone} placeholder="+1 555 010 1234" type="tel" autoComplete="tel" />
            <div className="sm:col-span-2">
              {registrationError && <InlineMessage kind="error" message={registrationError} />}
              {registeredMessage && <InlineMessage kind="success" message={registeredMessage} />}
              {registerVehicle.isPending && <LoadingState title="Registering vehicle" message="Saving vehicle details…" />}
              <button className="mt-3 w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300" disabled={registerVehicle.isPending} type="submit">
                {registerVehicle.isPending ? "Registering…" : "Register vehicle"}
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-cyan-700">GPS update</p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">Update vehicle location</h2>
              <p className="mt-1 text-xs text-slate-500">Coordinates are entered as separate latitude and longitude values.</p>
            </div>
            {selectedLocation?.current_location && (
              <button className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50" onClick={useSelectedCurrentLocation} type="button">
                Use latest coordinates
              </button>
            )}
            {proposedLocation?.vehicleId === effectiveSelectedId && <button className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50" onClick={() => { setProposedLocation(null); setLatitude(""); setLongitude(""); }} type="button">Cancel map selection</button>}
          </div>
          <form className="mt-5 grid gap-4 sm:grid-cols-2" noValidate onSubmit={submitLocation}>
            <label className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Vehicle</span>
              <SearchableSelect
                disabled={vehicles.length === 0 || updateLocation.isPending}
                emptyMessage="No vehicles match that number or driver name."
                getLabel={vehicleLabel}
                getSearchText={vehicleSearchText}
                getValue={vehicleValue}
                label="Vehicle for location update"
                onChange={switchSelectedVehicle}
                options={vehicles}
                placeholder={vehicles.length ? "Search vehicles…" : "No vehicles registered"}
                value={effectiveSelectedId}
              />
            </label>
            <Field label="Latitude" value={latitude} onChange={(value) => { setLatitude(value); setProposedLocation(null); }} placeholder="37.7749" type="number" inputMode="decimal" min={-90} max={90} step="any" />
            <Field label="Longitude" value={longitude} onChange={(value) => { setLongitude(value); setProposedLocation(null); }} placeholder="-122.4194" type="number" inputMode="decimal" min={-180} max={180} step="any" />
            <label className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Recorded at</span>
              <input
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                onChange={(event) => {
                  setTimestamp(event.target.value);
                  setTimestampMaximum(localDateTimeValue(new Date()));
                }}
                onFocus={() => setTimestampMaximum(localDateTimeValue(new Date()))}
                max={timestampMaximum}
                required
                type="datetime-local"
                value={timestamp}
              />
              {timestampIsFuture && <span className="mt-1 block text-xs text-rose-700" role="alert">Recorded at cannot be in the future.</span>}
              <span className="mt-1 block text-[10px] text-slate-400">Sent to the API as an RFC3339 timestamp in UTC.</span>
            </label>
            <div className="sm:col-span-2">
              {locationError && <InlineMessage kind="error" message={locationError} />}
              {locationUpdate && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3" role="status">
                  <p className="text-xs font-semibold text-emerald-900">Location update saved.</p>
                  <p className="mt-1 text-[11px] text-emerald-800">
                    {locationUpdate.current_geofences.length === 0
                      ? "Vehicle is outside all geofences."
                      : `Inside ${locationUpdate.current_geofences.length} geofence(s).`}
                  </p>
                  <MembershipList memberships={locationUpdate.current_geofences} emptyMessage="No current geofence memberships." />
                </div>
              )}
              {updateLocation.isPending && <LoadingState title="Saving location" message="Checking current geofence membership…" />}
              <button className="mt-3 w-full rounded-xl bg-cyan-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-cyan-800 focus:outline-none focus:ring-2 focus:ring-cyan-300 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300" disabled={updateLocation.isPending || vehicles.length === 0 || timestampIsFuture} type="submit">
                {updateLocation.isPending ? "Updating location…" : "Submit location update"}
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-1">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Live fleet map</h2>
            <p className="mt-0.5 text-xs text-slate-500">Latest known vehicle positions and saved geofence boundaries</p>
            {selectedVehicle && <p className="mt-1 text-xs font-medium text-cyan-800">Selected: {selectedVehicle.vehicle_number} · {selectedVehicle.driver_name}</p>}
          </div>
          <div className="flex flex-wrap gap-3 text-[10px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Vehicle</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-sky-600 bg-sky-100" /> Geofence</span>
          </div>
        </div>
        {geofencesQuery.isError && (
          <ErrorState
            title="Could not load geofence boundaries"
            message={geofencesQuery.error instanceof Error ? geofencesQuery.error.message : "The map can still show vehicle positions."}
            onRetry={() => void geofencesQuery.refetch()}
          />
        )}
        {vehiclesQuery.isSuccess && vehicles.length > 0 && locationLoading && (
          <LoadingState title="Loading current vehicle positions" message="Fetching the latest saved locations…" />
        )}
        {vehiclesQuery.isSuccess && vehicles.length > 0 && locationLoadError && (
          <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
            Some vehicle locations could not be loaded. Available positions are still shown.
          </p>
        )}
        <VehicleMap
          geofences={geofences}
          locations={vehicleLocations}
          vehicles={vehicles}
          onSelectVehicle={switchSelectedVehicle}
          onSelectLocation={selectMapLocation}
          selectedCoordinate={selectedCoordinate}
          proposedLocation={proposedLocation?.vehicleId === effectiveSelectedId ? proposedLocation.point : null}
          selectedVehicleId={effectiveSelectedId}
        />
        {selectedVehicle && <p className="mt-3 rounded-xl border border-cyan-100 bg-cyan-50 px-3 py-2 text-sm text-cyan-950">Updating <strong>{selectedVehicle.vehicle_number}</strong> · {selectedVehicle.driver_name}</p>}
        {selectedVehicle && selectedLocationQuery?.isSuccess && !selectedLocation?.current_location && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
            {selectedVehicle.vehicle_number} has no saved location yet, so the map cannot focus on a vehicle position. Click the map to choose a location.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1 pt-3 text-xs text-slate-500">
          <span>Vehicle points and geofence coordinates use latitude, longitude order.</span>
          <span>© OpenStreetMap contributors</span>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Registered vehicles</h2>
            <p className="mt-0.5 text-xs text-slate-500">Select a row to inspect its latest location and current geofence status.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-600">
            {vehiclesQuery.isSuccess ? `${vehicles.length} vehicle(s)` : "Fleet"}
          </span>
        </div>
        <div className="mt-4">
          {vehiclesQuery.isPending && <LoadingState title="Loading vehicles" message="Fetching registered fleet…" />}
          {vehiclesQuery.isError && (
            <ErrorState
              title="Could not load vehicles"
              message={vehiclesQuery.error instanceof Error ? vehiclesQuery.error.message : "Try again in a moment."}
              onRetry={() => void vehiclesQuery.refetch()}
            />
          )}
          {vehiclesQuery.isSuccess && vehicles.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
              <p className="text-sm font-medium text-slate-700">No vehicles registered</p>
              <p className="mt-1 text-xs text-slate-500">Register a vehicle above to start tracking its location.</p>
            </div>
          )}
          {vehiclesQuery.isSuccess && vehicles.length > 0 && (
            <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {vehicles.map((vehicle, index) => {
                const locationQuery = locationQueries[index];
                const location = locationQuery?.data;
                const isSelected = vehicle.id === effectiveSelectedId;
                return (
                  <li key={vehicle.id}>
                    <button
                      aria-pressed={isSelected}
                      className={`h-full w-full rounded-xl border p-4 text-left transition ${isSelected ? "border-blue-300 bg-blue-50/60 ring-1 ring-blue-100" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"}`}
                      onClick={() => switchSelectedVehicle(vehicle.id)}
                      type="button"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[10px] font-bold text-white" style={{ backgroundColor: vehicleColors[index % vehicleColors.length] }}>GPS</span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">{vehicle.vehicle_number}</p>
                            <p className="truncate text-xs text-slate-500">{vehicle.driver_name}</p>
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${vehicle.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                          {vehicle.status}
                        </span>
                      </div>
                      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-slate-100 pt-3 text-xs">
                        <VehicleDetail label="Type" value={vehicle.vehicle_type} />
                        <VehicleDetail label="Phone" value={vehicle.phone} />
                        <VehicleDetail label="Vehicle ID" value={shortId(vehicle.id)} />
                        <VehicleDetail label="Registered" value={formatDate(vehicle.created_at)} />
                      </dl>
                      <div className="mt-3 border-t border-slate-100 pt-3">
                        {locationQuery?.isPending && <p className="text-xs text-slate-500">Loading current location…</p>}
                        {locationQuery?.isError && <p className="text-xs text-rose-700">Current location unavailable.</p>}
                        {location && (
                          <>
                            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Latest location</p>
                            {location.current_location ? (
                              <p className="mt-1 text-xs font-medium tabular-nums text-slate-700">
                                {location.current_location.latitude.toFixed(5)}, {location.current_location.longitude.toFixed(5)}
                                <span className="ml-1 font-normal text-slate-400">· {formatDate(location.current_location.timestamp)}</span>
                              </p>
                            ) : (
                              <p className="mt-1 text-xs text-slate-500">No location update received yet.</p>
                            )}
                            <div className="mt-2">
                              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Current geofences</p>
                              <MembershipList
                                memberships={location.current_geofences}
                                emptyMessage={location.current_location ? "Outside all geofences." : "Memberships will appear after a location update."}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {selectedVehicle && selectedLocation && (
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-blue-950">Selected vehicle: {selectedVehicle.vehicle_number}</p>
              <span className="text-[10px] text-blue-800">GET /vehicles/location/{shortId(selectedVehicle.id)}</span>
            </div>
            <p className="mt-1 text-xs text-blue-900">
              {selectedLocation.current_location
                ? `Latest GPS ping: ${selectedLocation.current_location.latitude.toFixed(6)}, ${selectedLocation.current_location.longitude.toFixed(6)} at ${formatDate(selectedLocation.current_location.timestamp)}`
                : "This vehicle has no saved GPS location yet."}
            </p>
            <MembershipList memberships={selectedLocation.current_geofences} emptyMessage="Current membership: outside all geofences." />
          </div>
        )}
      </section>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  autoComplete,
  inputMode,
  min,
  max,
  step,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
  inputMode?: "decimal";
  min?: number;
  max?: number;
  step?: string;
}) {
  return (
    <label>
      <span className="mb-1.5 block text-xs font-semibold text-slate-700">{label}</span>
      <input
        autoComplete={autoComplete}
        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        inputMode={inputMode}
        max={max}
        min={min}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required
        step={step}
        type={type}
        value={value}
      />
    </label>
  );
}

function VehicleDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="truncate text-xs font-medium text-slate-700" title={value}>{value}</dd>
    </div>
  );
}

function InlineMessage({ kind, message }: { kind: "error" | "success"; message: string }) {
  return (
    <p
      className={`rounded-xl border px-3 py-2.5 text-xs ${kind === "error" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}
      role={kind === "error" ? "alert" : "status"}
    >
      {message}
    </p>
  );
}
