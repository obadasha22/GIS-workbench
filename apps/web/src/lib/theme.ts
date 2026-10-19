export type Theme = "light" | "dark";

export function storedTheme(): Theme {
  return localStorage.getItem("theme") === "dark" ? "dark" : "light";
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle("dark", theme === "dark");
  localStorage.setItem("theme", theme);
}
