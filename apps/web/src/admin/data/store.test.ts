import { describe, expect, it } from "vitest";
import { BackOfficeError, sampleTables } from "./store";
import { memoryStorage, sampleUser, testBackOffice } from "./testing";
import { pagesFor } from "../pages";

describe("sample back office", () => {
  it("loads every sample record through the contract schemas", () => {
    const tables = sampleTables();
    expect(tables.parcels).toHaveLength(6);
    expect(tables.listings).toHaveLength(8);
    expect(tables.rights.length).toBeGreaterThan(0);
  });

  it("shows agents only their own listings and staff all of them", async () => {
    const { data, as } = testBackOffice("agent");
    const own = await data.listings();
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((l) => l.authorId === "sample-agent-1")).toBe(true);
    as("editor");
    expect(await data.listings()).toHaveLength(8);
    expect(await data.listings("draft")).toHaveLength(1);
  });

  it("refuses parcels below editor and everything without a user", async () => {
    const { data, as } = testBackOffice("agent");
    await expect(data.parcels()).rejects.toEqual(new BackOfficeError("access_denied"));
    as(null);
    await expect(data.me()).rejects.toThrow("access_denied");
    as("editor");
    expect(await data.parcels()).toHaveLength(6);
  });

  it("starts again from the sample data on reset or unreadable storage", async () => {
    const storage = memoryStorage();
    storage.setItem("admin.sampleData.v1", "{not json");
    const { data } = testBackOffice("admin", storage);
    expect(await data.parcels()).toHaveLength(6);
    data.reset();
    expect(storage.items.size).toBe(0);
  });

  it("manages users and records access change events", async () => {
    const { data, as } = testBackOffice("admin");
    const users = await data.users();
    expect(users.length).toBeGreaterThan(0);

    const target = users.find((u) => u.id === "sample-agent-1")!;
    const updated = await data.changeUserAccess(target.id, {
      role: "agent",
      status: "suspended",
      agencyId: target.agencyId,
      agentVerified: target.agentVerified,
      reason: "Temporary suspension for review",
      version: target.version,
    });
    expect(updated.status).toBe("suspended");

    const events = await data.userEvents(target.id);
    expect(events.length).toBeGreaterThan(0);
    expect(events[0]?.kind).toBe("access_changed");
    expect(events[0]?.reason).toBe("Temporary suspension for review");

    as("supervisor");
    await expect(data.users()).rejects.toMatchObject({ code: "access_denied" });
  });

  it("handles invitations with role restrictions", async () => {
    const { data, as } = testBackOffice("supervisor");
    const list = await data.invitations();
    expect(list.length).toBeGreaterThan(0);

    const created = await data.createInvitation({
      email: "new-member@example.org",
      role: "member",
      agencyId: null,
      note: "Invited by supervisor",
    });
    expect(created.token).toBeDefined();
    expect(created.status).toBe("open");

    // Supervisor cannot invite admin or editor
    await expect(
      data.createInvitation({
        email: "staff@example.org",
        role: "editor",
        agencyId: null,
        note: null,
      }),
    ).rejects.toMatchObject({ code: "access_denied" });

    // Admin can invite editor
    as("admin");
    const editorInv = await data.createInvitation({
      email: "staff@example.org",
      role: "editor",
      agencyId: null,
      note: null,
    });
    expect(editorInv.role).toBe("editor");

    // Revoking
    await data.revokeInvitation(editorInv.id);
    const updatedList = await data.invitations();
    expect(updatedList.find((i) => i.id === editorInv.id)?.status).toBe("revoked");
  });

  it("approves and rejects access requests", async () => {
    const { data } = testBackOffice("supervisor");
    const pending = await data.accessRequests("pending");
    expect(pending.length).toBeGreaterThan(0);

    const req = pending[0]!;
    const approved = await data.decideAccessRequest(req.id, {
      decision: "approve",
      role: "agent",
      agencyId: null,
      reason: null,
      version: req.version,
    });
    expect(approved.status).toBe("approved");

    const approvedList = await data.accessRequests("approved");
    expect(approvedList.some((r) => r.id === req.id)).toBe(true);
  });
});

describe("admin pages by role", () => {
  it("opens more pages the higher the role", () => {
    expect(pagesFor(null)).toEqual([]);
    expect(pagesFor(sampleUser("member"))).toEqual([]);
    expect(pagesFor(sampleUser("agent"))).toEqual(["listings"]);
    // The observer reads what staff read, and reviews nothing.
    expect(pagesFor(sampleUser("observer"))).toEqual(["listings", "parcels"]);
    expect(pagesFor(sampleUser("editor"))).toEqual(["listings", "parcels"]);
    expect(pagesFor(sampleUser("supervisor"))).toEqual([
      "listings",
      "parcels",
      "review",
      "requests",
      "invitations",
    ]);
    expect(pagesFor(sampleUser("admin"))).toEqual([
      "listings",
      "parcels",
      "review",
      "requests",
      "invitations",
      "users",
    ]);
  });
});
