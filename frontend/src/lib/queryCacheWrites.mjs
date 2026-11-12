function sortedWithNewestFirst(items, newItem, idField) {
  const itemsWithoutDuplicate = items.filter((item) => item[idField] !== newItem[idField]);
  return [newItem, ...itemsWithoutDuplicate].sort((left, right) => {
    const difference = Date.parse(right.created_at) - Date.parse(left.created_at);
    return Number.isNaN(difference) ? 0 : difference;
  });
}

export async function updateVehicleListCache(queryClient, created) {
  const queryKey = ["vehicles"];
  await queryClient.cancelQueries({ queryKey, exact: true });
  const previous = queryClient.getQueryData(queryKey);
  const { time_ns: timeNs, ...vehicle } = created;
  if (previous) {
    queryClient.setQueryData(queryKey, {
      vehicles: sortedWithNewestFirst(previous.vehicles ?? [], vehicle, "id"),
      time_ns: timeNs ?? previous.time_ns ?? "",
    });
    return;
  }
  // A single POST response cannot reconstruct an uncached full vehicle list.
  await queryClient.refetchQueries({ queryKey, exact: true, type: "active" });
}

export async function updateGeofenceCaches(queryClient, created) {
  const { status: _status, time_ns: timeNs, ...geofence } = created;
  await queryClient.cancelQueries({
    queryKey: ["geofences"],
    predicate: (query) => !query.queryKey[1] || query.queryKey[1] === geofence.category,
  });
  const missingMatchingKeys = [];
  for (const [queryKey, previous] of queryClient.getQueriesData({ queryKey: ["geofences"] })) {
    const categoryFilter = queryKey[1];
    if (categoryFilter && categoryFilter !== geofence.category) continue;
    if (!previous) {
      missingMatchingKeys.push(queryKey);
      continue;
    }

    queryClient.setQueryData(queryKey, {
      geofences: sortedWithNewestFirst(previous.geofences ?? [], geofence, "id"),
      time_ns: timeNs ?? previous.time_ns,
    });
  }
  await Promise.all(missingMatchingKeys.map((queryKey) =>
    queryClient.refetchQueries({ queryKey, exact: true, type: "active" })),
  );
}

export async function updateAlertCaches(queryClient, created) {
  const { time_ns: timeNs, ...rule } = created;
  await queryClient.cancelQueries({
    queryKey: ["alerts"],
    predicate: (query) => {
      const [geofenceFilter, vehicleFilter] = query.queryKey.slice(1);
      const matchesGeofence = !geofenceFilter || geofenceFilter === rule.geofence_id;
      const matchesVehicle = !vehicleFilter || rule.vehicle_id === null || vehicleFilter === rule.vehicle_id;
      return matchesGeofence && matchesVehicle;
    },
  });
  const missingMatchingKeys = [];
  for (const [queryKey, previous] of queryClient.getQueriesData({ queryKey: ["alerts"] })) {
    const [geofenceFilter, vehicleFilter] = queryKey.slice(1);
    if (geofenceFilter && geofenceFilter !== rule.geofence_id) continue;
    // GET /alerts includes all-vehicle rules when a vehicle_id filter is set.
    if (vehicleFilter && rule.vehicle_id !== null && vehicleFilter !== rule.vehicle_id) continue;
    if (!previous) {
      missingMatchingKeys.push(queryKey);
      continue;
    }

    queryClient.setQueryData(queryKey, {
      alerts: sortedWithNewestFirst(previous.alerts ?? [], rule, "alert_id"),
      time_ns: timeNs ?? previous.time_ns,
    });
  }
  await Promise.all(missingMatchingKeys.map((queryKey) =>
    queryClient.refetchQueries({ queryKey, exact: true, type: "active" })),
  );
}

export async function updateVehicleLocationCache(queryClient, result, vehicles, geofences) {
  const currentLocation = result.current_location;
  if (!currentLocation) return;

  const queryKey = ["vehicle-location", result.vehicle_id];
  await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData(["vehicle-location", result.vehicle_id], (previous) => {
    const previousTimestamp = Date.parse(previous?.current_location?.timestamp ?? "");
    const nextTimestamp = Date.parse(currentLocation.timestamp);
    if (Number.isFinite(previousTimestamp) && Number.isFinite(nextTimestamp) && previousTimestamp > nextTimestamp) {
      return previous;
    }

    return {
      vehicle_id: result.vehicle_id,
      vehicle_number: previous?.vehicle_number ?? vehicles.find((vehicle) => vehicle.id === result.vehicle_id)?.vehicle_number ?? "",
      current_location: currentLocation,
      current_geofences: result.current_geofences.map((membership) => ({
        ...membership,
        category: membership.category
          ?? geofences.find((geofence) => geofence.id === membership.geofence_id)?.category
          ?? previous?.current_geofences?.find((item) => item.geofence_id === membership.geofence_id)?.category
          ?? "delivery_zone",
      })),
      time_ns: result.time_ns,
    };
  });
}
