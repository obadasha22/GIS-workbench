import { BrowserRouter, Route, Routes } from "react-router";
import Shell from "./components/Shell";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import { authUrl } from "./lib/auth-client";
import { useTranslation } from "react-i18next";
import PreviewPage from "./pages/PreviewPage";

export default function App() {
  const { t } = useTranslation();
  if (!authUrl)
    return (
      <main className="mx-auto max-w-xl p-8" data-testid="setup-required">
        <h1 className="text-2xl font-bold">{t("setup.title")}</h1>
        <p className="my-4">{t("setup.auth")}</p>
        <code dir="ltr" className="block rounded border p-4">
          apps/web/.env.example → apps/web/.env.local
        </code>
        <p className="mt-4">{t("setup.restart")}</p>
      </main>
    );
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<HomePage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="preview" element={<PreviewPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
