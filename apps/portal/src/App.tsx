import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import Shell from "./components/Shell";
import ListingPage from "./pages/ListingPage";
import SearchPage from "./pages/SearchPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<SearchPage />} />
          <Route path="listings/:id" element={<ListingPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
