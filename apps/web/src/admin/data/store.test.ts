import { describe, expect, it } from "vitest";
import { BackOfficeError, sampleTables } from "./store";
import { memoryStorage, sampleUser, testBackOffice } from "./testing";
import { pagesFor } from "../pages";

describe("sample back office", () => {
  it("loads every sample record through the contract schemas", () => {
    const tables = sampleTables();
    expect(tables.parcels).toHaveLength(6);
    expect(tables.listings).toHaveLength(9);
    expect(tables.rights.length).toBeGreaterThan(0);
  });

  it("shows agents only their own listings and staff all of them", async () => {
    const { data, as } = testBackOffice("agent");
    const own = await data.listings();
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((l) => l.authorId === "sample-agent-1")).toBe(true);
    as("editor");
    expect(await data.listings()).toHaveLength(9);
    expect(await data.listings("draft")).toHaveLength(2);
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

    const filtered = await data.users({ q: "sample-agent-1" });
    expect(filtered.length).toBe(1);
    expect(filtered[0]?.id).toBe("sample-agent-1");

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
    const created = await data.createInvitation({
      email: "new-member@example.org",
      role: "member",
      agencyId: null,
      note: "Invited by supervisor",
    });
    expect(created.token).toBeDefined();
    expect(created.status).toBe("open");
    // A supervisor sees their own invitations only.
    const list = await data.invitations();
    expect(list.items.map((i) => i.id)).toEqual([created.id]);

    // An active account needs no invitation.
    await expect(
      data.createInvitation({
        email: "sample-member-1@example.org",
        role: "member",
        agencyId: null,
        note: null,
      }),
    ).rejects.toMatchObject({ code: "already_member" });

    // A fresh link keeps the invitation and changes the token.
    const renewed = await data.renewInvitation(created.id);
    expect(renewed.id).toBe(created.id);
    expect(renewed.token).not.toBe(created.token);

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
    const updatedList = await data.invitations({ status: "revoked" });
    expect(updatedList.items.find((i) => i.id === editorInv.id)?.status).toBe("revoked");

    // Nobody becomes an admin on the Users page.
    const member = (await data.users()).find((u) => u.id === "sample-member-1")!;
    await expect(
      data.changeUserAccess(member.id, {
        role: "admin",
        status: "active",
        agencyId: null,
        agentVerified: false,
        reason: null,
        version: member.version,
      }),
    ).rejects.toMatchObject({ code: "second_admin_required" });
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

    // Cannot review one's own access request
    const tables = sampleTables();
    tables.accessRequests.push({
      id: "own-req",
      userId: "sample-supervisor-1",
      email: "supervisor@example.org",
      kind: "member",
      displayName: "Supervisor",
      phone: "+963912345678",
      reason: "Self request for testing",
      agencyName: null,
      licenseNo: null,
      status: "pending",
      decidedBy: null,
      decidedAt: null,
      rejectionReason: null,
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const ownStorage = memoryStorage();
    ownStorage.setItem("admin.sampleData.v1", JSON.stringify(tables));
    const { data: ownData } = testBackOffice("supervisor", ownStorage);
    await expect(
      ownData.decideAccessRequest("own-req", {
        decision: "approve",
        role: "member",
        agencyId: null,
        reason: null,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: "self_review" });
  });
});

describe("admin pages by role", () => {
  it("opens more pages the higher the role", () => {
    expect(pagesFor(null)).toEqual([]);
    expect(pagesFor(sampleUser("member"))).toEqual([]);
    expect(pagesFor(sampleUser("agent"))).toEqual(["listings"]);
    // The observer reads what staff read, and reviews nothing.
    expect(pagesFor(sampleUser("observer"))).toEqual([
      "listings",
      "layers",
      "parcels",
      "areas",
      "interested",
      "categories",
    ]);
    expect(pagesFor(sampleUser("editor"))).toEqual([
      "listings",
      "layers",
      "parcels",
      "areas",
      "interested",
      "categories",
    ]);
    expect(pagesFor(sampleUser("supervisor"))).toEqual([
      "listings",
      "layers",
      "parcels",
      "areas",
      "review",
      "interested",
      "requests",
      "invitations",
      "access",
      "categories",
    ]);
    expect(pagesFor(sampleUser("admin"))).toEqual([
      "listings",
      "layers",
      "parcels",
      "areas",
      "review",
      "interested",
      "requests",
      "invitations",
      "access",
      "categories",
      "settings",
      "users",
    ]);
  });
});
