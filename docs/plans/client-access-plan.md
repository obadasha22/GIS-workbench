# Client access packages (plan, 2026-11-04)

Status: built on branch `obada/client-access` (handoff record 73). Migration 011 not applied to Neon; not deployed.

## Goal

Each approved client (role `member`) sees only the listings and map content an admin or
supervisor allows. Today every approved client sees every published listing.

## Decisions (owner's Q&A, 2026-11-04)

- **Limited by:** category, property type (sub-type) and deal type. Areas are not limited.
- **Assigned through packages.** The admin builds named access packages; each client gets one.
  The admin can then tick or untick single items for one person (add and remove).
- **Default:** one package is marked default. New clients get it, and so do the clients already
  approved.
- **Applies to clients only.** Agents and staff see everything. Admins and supervisors make the
  changes.
- **Hidden means gone.** A listing outside a client's access is not on the map, the list or the
  counts, and a direct link says "not available".
- **Extra controls in the same place:** which shown team-map layers the client sees, an access
  end date, contact reveal (phone/WhatsApp) on or off, and prices shown or "price on request".
- **Set when approving a request.** Added by Claude: also on the user's page, so access can be
  changed later. Without it the per-user tweak and the end date have no home.

## Model

A package's rules (shared Zod contract, `packages/shared/src/realestate/access-package.ts`):

| Field             | Meaning                                              |
| ----------------- | ---------------------------------------------------- |
| `categories`      | Allowed categories; a category allows all its types. |
| `subtypes`        | Single types allowed outside an allowed category.    |
| `blockedSubtypes` | Types removed inside an allowed category.            |
| `dealTypes`       | Allowed deal types.                                  |
| `teamLayers`      | `all`, or a list of shown team-map layer ids.        |
| `contact`         | Contact reveal on or off.                            |
| `prices`          | Prices shown or hidden.                              |

A listing is visible when its type is allowed (through its category or by name, and not
blocked) **and** its deal type is allowed.

**Per user:** a package id, an `overrides` object with the same fields (each field replaces the
package's value), and `accessUntil` (a date). After that date the client falls back to the
default package, without overrides.

**Migration 011** (needs the owner's yes to apply):

- `realestate.access_packages`: id, name ar/en, rules jsonb, is_default (exactly one), version,
  timestamps.
- `realestate.users`: `package_id`, `access_overrides` jsonb, `access_until`.
- The seed package "Everything", marked default, so current clients see what they see today.
- Every change goes to `realestate.history`.

## Phases

1. **Contract and rules.** The schemas, one `effectiveAccess(user, packages, today)` function
   and `listingVisible(listing, access)`, with unit tests (overrides, end date, blocked types).
2. **API.** Enforced on the server, never only in the UI:
   - `/listings/search`, `/pins`, `/map`, `/shapes` and `/listings/:id` filter by the client's
     access in SQL.
   - Counts, similar listings and named-area counts follow the same filter.
   - `/listings/:id/contact` refuses (403) without contact access.
   - Without price access, prices are stripped from every answer, and the price filter and
     sort are refused, because a price filter would reveal prices.
   - `/map-layers` returns only the allowed shown layers.
   - **Edge cache.** Search answers are cached per URL today and shared by all clients. The
     cache key gains a hash of the client's effective access, so two clients with the same
     access still share entries, and one client never gets another's.
   - Admin routes: package list, create, edit and delete (a package in use cannot be deleted;
     the default cannot be removed), set a user's package, overrides and end date, and
     `package_id` on the access-request approval.
   - DB tests for each route and role.
3. **Back office.**
   - New page "Access packages" (`/admin/access-packages`): name, a category → type tree with
     checkboxes, deal types, team layers, the contact and price switches, and "default".
   - The approval dialog on the requests page gets a package select and a "Customize for this
     person" panel (the same tree, showing what differs from the package).
   - The user page gets the same panel, plus the end date and a summary of what this client
     sees.
4. **Clients' map.**
   - Filter chips and drawers offer only the allowed categories, types and deals.
   - Prices show "price on request", and price filters and sorts are hidden.
   - The contact button is hidden without contact access.
   - The client sees a short line on what their access covers, without naming what is hidden.
5. **Ship.** Unit, DB and browser checks (Arabic and English, phone width), then a handoff
   record. Applying migration 011, deploying and pushing each need the owner's yes.

## Risks

- **Listing photos.** They are in a public bucket. A hidden listing's photo URL still opens if
  someone has the link (the URLs are unguessable ids). Moving photos behind the API is a
  separate job.
- **Cache hits.** Hits fall for clients with unusual per-user tweaks; the cost is a few more
  Neon reads.
- **The listing reads change shape.** Every listing read changes, so this needs the DB tests
  before the preview.
