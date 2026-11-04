import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import Shell from "./components/Shell";
import { PortalSessionProvider, RequireMember } from "./data/session";
import InvitePage from "./pages/InvitePage";
import LandingPage from "./pages/LandingPage";
import PendingPage from "./pages/PendingPage";
import RequestAccessPage from "./pages/RequestAccessPage";
import SignInPage from "./pages/SignInPage";

// MapLibre and the basemap code load only with the pages that draw a map (UX-15).
const SearchPage = lazy(() => import("./pages/SearchPage"));
const ListingPage = lazy(() => import("./pages/ListingPage"));

import { usePortalSession } from "./data/session";

function IndexRoute() {
  const { status, user } = usePortalSession();
  if (status === "loading") {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }
  if (status === "authenticated" && user?.status === "active") {
    return <SearchPage />;
  }
  return <LandingPage />;
}

export default function App() {
  return (
    <BrowserRouter>
      <PortalSessionProvider>
        <Suspense
          fallback={
            <div className="flex h-64 items-center justify-center">
              <div className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            </div>
          }
        >
          <Routes>
          <Route element={<Shell />}>
            <Route index element={<IndexRoute />} />
            <Route path="sign-in" element={<SignInPage />} />
            <Route path="request-access" element={<RequestAccessPage />} />
            <Route path="pending" element={<PendingPage />} />
            <Route path="invite/:token" element={<InvitePage />} />
            <Route path="search" element={<Navigate to="/" replace />} />
            <Route
              path="listings/:id"
              element={
                <RequireMember>
                  <ListingPage />
                </RequireMember>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
          </Routes>
        </Suspense>
      </PortalSessionProvider>
    </BrowserRouter>
  );
}

