import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import Shell from "./components/Shell";
import HomePage from "./pages/HomePage";
import AdminLayout, { RequireLevel } from "./admin/AdminLayout";
import Dashboard from "./admin/Dashboard";
import ParcelsPage from "./admin/ParcelsPage";
import NamedAreasPage from "./admin/NamedAreasPage";
import TeamMapPage from "./admin/TeamMapPage";
import LayersPage from "./admin/LayersPage";
import LayerDetailPage from "./admin/LayerDetailPage";
import ListingsPage from "./admin/ListingsPage";
import ListingEditorPage from "./admin/ListingEditor";
import ReviewPage from "./admin/ReviewPage";

import CategoriesPage from "./admin/CategoriesPage";
import SettingsPage from "./admin/SettingsPage";
import UsersPage from "./admin/UsersPage";
import InvitationsPage from "./admin/InvitationsPage";
import AccessRequestsPage from "./admin/AccessRequestsPage";
import AccessPackagesPage from "./admin/AccessPackagesPage";
import InterestedPage from "./admin/InterestedPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<HomePage />} />
          {/* The back office; the public portal (apps/portal) takes / at the merge stage. */}
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<Dashboard />} />
            <Route
              path="map"
              element={
                <RequireLevel level="staff_read">
                  <TeamMapPage />
                </RequireLevel>
              }
            />
            <Route path="layers" element={<LayersPage />} />
            <Route path="layers/:id" element={<LayerDetailPage />} />

            <Route path="listings" element={<ListingsPage />} />
            <Route path="listings/:id" element={<ListingEditorPage />} />
            <Route path="parcels" element={<ParcelsPage />} />
            <Route path="areas" element={<NamedAreasPage />} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="categories" element={<CategoriesPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="invitations" element={<InvitationsPage />} />
            <Route path="requests" element={<AccessRequestsPage />} />
            <Route path="access" element={<AccessPackagesPage />} />
            <Route path="interested" element={<InterestedPage />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
