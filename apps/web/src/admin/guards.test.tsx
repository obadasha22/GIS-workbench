import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { hasAccess, type User } from "@damascus/shared";
import { sampleTables } from "./data/store";
import { memoryStorage, sampleUser, testBackOffice } from "./data/testing";
import { ADMIN_PAGES, pageLevel, pagesFor, type AdminPage } from "./pages";

const ROLES: User["role"][] = ["member", "agent", "editor", "observer", "supervisor", "admin"];
const listingId = sampleTables().listings[0]!.id;

describe("the data layer guards each role as the API does", () => {
  // What each admin page reads first; history is read on the review page.
  const reads: Record<AdminPage, ((data: ReturnType<typeof testBackOffice>["data"]) => unknown)[]> =
    {
      listings: [(data) => data.listings()],
      layers: [(data) => data.namedAreas()],
      parcels: [(data) => data.parcels()],
      areas: [(data) => data.namedAreas()],
      review: [(data) => data.review()],
      interested: [(data) => data.contactReveals()],
      requests: [(data) => data.accessRequests()],
      invitations: [(data) => data.invitations()],
      access: [(data) => data.accessPackages()],
      users: [(data) => data.users()],
      categories: [(data) => data.catalogItems("listing_category")],
      settings: [(data) => data.settings()],
    };

  for (const role of ROLES)
    it(`lets ${role} read only behind the pages its menu shows`, async () => {
      const { data } = testBackOffice(role);
      const open = pagesFor(sampleUser(role));
      for (const { path } of ADMIN_PAGES)
        for (const read of reads[path]) {
          const result = Promise.resolve().then(() => read(data));
          if (open.includes(path)) await expect(result).resolves.toBeDefined();
          else await expect(result).rejects.toThrow("access_denied");
        }
      const history = data.history("listing", listingId);
      if (hasAccess(sampleUser(role), "staff_read")) await expect(history).resolves.toBeDefined();
      else await expect(history).rejects.toThrow("access_denied");
    });

  it("opens no page and reads nothing without a user", async () => {
    const { data, as } = testBackOffice("admin");
    as(null);
    expect(pagesFor(null)).toEqual([]);
    await expect(data.listings()).rejects.toThrow("access_denied");
  });
});

describe("every admin page refuses roles below its menu level", () => {
  const storage = memoryStorage();
  let pages: Record<AdminPage | "listingEditor" | "layerDetail", ComponentType>;
  let SessionProvider: ComponentType<{ children: React.ReactNode }>;

  beforeAll(async () => {
    // The session and i18n read localStorage when they load.
    vi.stubGlobal("localStorage", storage);
    storage.setItem("locale", "en");
    ({ SessionProvider } = await import("./session"));
    await import("../i18n");
    pages = {
      listings: (await import("./ListingsPage")).default,
      listingEditor: (await import("./ListingEditor")).default,
      layers: (await import("./LayersPage")).default,
      layerDetail: (await import("./LayerDetailPage")).default,
      parcels: (await import("./ParcelsPage")).default,
      areas: (await import("./NamedAreasPage")).default,
      review: (await import("./ReviewPage")).default,
      interested: (await import("./InterestedPage")).default,
      requests: (await import("./AccessRequestsPage")).default,
      invitations: (await import("./InvitationsPage")).default,
      access: (await import("./AccessPackagesPage")).default,
      users: (await import("./UsersPage")).default,
      categories: (await import("./CategoriesPage")).default,
      settings: (await import("./SettingsPage")).default,
    };
  });

  const render = (role: User["role"], Page: ComponentType) => {
    storage.setItem("admin.devUser", sampleUser(role).id);
    return renderToString(
      <MemoryRouter>
        <SessionProvider>
          <Page />
        </SessionProvider>
      </MemoryRouter>,
    );
  };

  // The parcel and named area editors draw their map at once, which needs a browser: only refusals render here.
  const guarded: [keyof typeof pages, AdminPage, { refusalsOnly?: true }][] = [
    ["listings", "listings", {}],
    ["listingEditor", "listings", {}],
    ["layers", "layers", {}],
    ["layerDetail", "layers", {}],
    ["parcels", "parcels", { refusalsOnly: true }],
    ["areas", "areas", { refusalsOnly: true }],
    ["review", "review", {}],
    ["interested", "interested", {}],
    ["requests", "requests", {}],
    ["invitations", "invitations", {}],
    ["users", "users", {}],
    ["categories", "categories", {}],
    ["settings", "settings", {}],
  ];
  for (const [name, page, { refusalsOnly }] of guarded)
    it(`guards ${name}`, () => {
      // Members are not offered in the role switcher; agents are the lowest role there.
      for (const role of ROLES.filter((r) => r !== "member")) {
        const allowed = hasAccess(sampleUser(role), pageLevel(page));
        if (allowed && refusalsOnly) continue;
        const html = render(role, pages[name]);
        expect(html.includes("Your role cannot open this page."), `${name} as ${role}`).toBe(
          !allowed,
        );
      }
    });
});
