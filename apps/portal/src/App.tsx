import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import Shell from "./components/Shell";
import { PortalSessionProvider, RequireMember } from "./data/session";
import InvitePage from "./pages/InvitePage";
import LandingPage from "./pages/LandingPage";
import ListingPage from "./pages/ListingPage";
import PendingPage from "./pages/PendingPage";
import RequestAccessPage from "./pages/RequestAccessPage";
import SearchPage from "./pages/SearchPage";
import SignInPage from "./pages/SignInPage";

export default function App() {
  return (
    <BrowserRouter>
      <PortalSessionProvider>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<LandingPage />} />
            <Route path="sign-in" element={<SignInPage />} />
            <Route path="request-access" element={<RequestAccessPage />} />
            <Route path="pending" element={<PendingPage />} />
            <Route path="invite/:token" element={<InvitePage />} />
            <Route
              path="search"
              element={
                <RequireMember>
                  <SearchPage />
                </RequireMember>
              }
            />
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
      </PortalSessionProvider>
    </BrowserRouter>
  );
}

