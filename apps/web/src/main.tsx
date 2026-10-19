import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { applyLocale, storedLocale } from "./i18n";
import { applyTheme, storedTheme } from "./lib/theme";

applyLocale(storedLocale());
applyTheme(storedTheme());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
