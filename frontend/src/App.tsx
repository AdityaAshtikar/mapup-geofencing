import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import { AppShell } from "./components/AppShell";
import { DashboardPage } from "./pages/DashboardPage";
import { LoadingState } from "./components/PageState";

const GeofencesPage = lazy(() => import("./pages/GeofencesPage").then((module) => ({ default: module.GeofencesPage })));
const VehiclesPage = lazy(() => import("./pages/VehiclesPage").then((module) => ({ default: module.VehiclesPage })));
const AlertsPage = lazy(() => import("./pages/AlertsPage").then((module) => ({ default: module.AlertsPage })));
const ViolationHistoryPage = lazy(() => import("./pages/ViolationHistoryPage").then((module) => ({ default: module.ViolationHistoryPage })));

function PageLoading() {
  return <LoadingState title="Loading page" message="Preparing this section…" />;
}

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate replace to="/dashboard" />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="geofences" element={<Suspense fallback={<PageLoading />}><GeofencesPage /></Suspense>} />
        <Route path="vehicles" element={<Suspense fallback={<PageLoading />}><VehiclesPage /></Suspense>} />
        <Route path="alerts" element={<Suspense fallback={<PageLoading />}><AlertsPage /></Suspense>} />
        <Route path="violations/history" element={<Suspense fallback={<PageLoading />}><ViolationHistoryPage /></Suspense>} />
        <Route path="*" element={<Navigate replace to="/dashboard" />} />
      </Route>
    </Routes>
  );
}
