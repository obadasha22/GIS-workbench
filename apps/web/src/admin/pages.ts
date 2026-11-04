import { hasAccess, type AccessLevel, type User } from "@damascus/shared";

/** Back-office pages under /admin and the lowest access level that opens each one. */
export const ADMIN_PAGES = [
  { path: "listings", level: "back_office_read" },
  { path: "parcels", level: "staff_read" },
  { path: "areas", level: "staff_read" },
  { path: "review", level: "supervisor" },
  { path: "interested", level: "staff_read" },
  { path: "requests", level: "supervisor" },
  { path: "invitations", level: "supervisor" },
  { path: "access", level: "supervisor" },
  { path: "categories", level: "staff_read" },
  { path: "settings", level: "admin" },
  { path: "users", level: "admin" },
] as const satisfies readonly { path: string; level: AccessLevel }[];
export type AdminPage = (typeof ADMIN_PAGES)[number]["path"];

/** The lowest access level that opens `page`; the menu and the page guard both use it. */
export function pageLevel(page: AdminPage): AccessLevel {
  return ADMIN_PAGES.find((p) => p.path === page)!.level;
}

/** The pages a user's role opens: agents their listings, data entry parcels too, and so on. */
export function pagesFor(user: User | null): AdminPage[] {
  return ADMIN_PAGES.filter((page) => user && hasAccess(user, page.level)).map((p) => p.path);
}
