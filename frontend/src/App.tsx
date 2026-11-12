import { Navigate, Route, Routes } from "react-router";
import { AppShell } from "./components/AppShell";
import { DashboardPage } from "./pages/DashboardPage";
import { GeofencesPage } from "./pages/GeofencesPage";
import { VehiclesPage } from "./pages/VehiclesPage";
import { AlertsPage } from "./pages/AlertsPage";
import { ViolationHistoryPage } from "./pages/ViolationHistoryPage";

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate replace to="/dashboard" />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="geofences" element={<GeofencesPage />} />
        <Route path="vehicles" element={<VehiclesPage />} />
        <Route path="alerts" element={<AlertsPage />} />
        <Route path="violations/history" element={<ViolationHistoryPage />} />
        <Route path="*" element={<Navigate replace to="/dashboard" />} />
      </Route>
    </Routes>
  );
}
