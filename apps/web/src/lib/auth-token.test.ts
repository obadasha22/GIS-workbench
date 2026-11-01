import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The SDK is mocked: these tests cover only the token cache in lib/auth.ts (same rules as the
// members app copy).
const sdk = vi.hoisted(() => ({
  token: vi.fn<() => Promise<{ data: { token: string } | null }>>(),
  signOut: vi.fn(async () => ({})),
}));
vi.mock("@neondatabase/auth", () => ({ createAuthClient: () => sdk }));

/** A JWT whose only meaningful part is its expiry, in seconds from now. */
function jwt(secondsLeft: number, id: string): string {
  const exp = Math.floor(Date.now() / 1000) + secondsLeft;
  const payload = Buffer.from(JSON.stringify({ exp, id })).toString("base64url");
  return `e30.${payload}.sig`;
}

/** A fresh copy of the module, so each test starts with an empty cache. */
async function load() {
  vi.resetModules();
  return import("./auth");
}

describe("authToken", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { origin: "https://atlas.example" } });
    vi.useFakeTimers({ now: new Date("2026-11-01T10:00:00Z"), toFake: ["Date"] });
    sdk.token.mockReset();
    sdk.signOut.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reuses a cached token until a minute before it expires", async () => {
    const { authToken } = await load();
    const first = jwt(15 * 60, "a");
    sdk.token.mockResolvedValueOnce({ data: { token: first } });
    expect(await authToken()).toBe(first);
    vi.setSystemTime(Date.now() + 13 * 60_000);
    expect(await authToken()).toBe(first);
    expect(sdk.token).toHaveBeenCalledTimes(1);
  });

  it("renews inside the last minute", async () => {
    const { authToken } = await load();
    const first = jwt(15 * 60, "a");
    const second = jwt(30 * 60, "b");
    sdk.token
      .mockResolvedValueOnce({ data: { token: first } })
      .mockResolvedValueOnce({ data: { token: second } });
    await authToken();
    vi.setSystemTime(Date.now() + 14 * 60_000 + 30_000);
    expect(await authToken()).toBe(second);
    expect(sdk.token).toHaveBeenCalledTimes(2);
  });

  it("lets concurrent callers share one renewal", async () => {
    const { authToken } = await load();
    let release: (value: { data: { token: string } }) => void = () => undefined;
    sdk.token.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    const calls = [authToken(), authToken(), authToken()];
    await Promise.resolve();
    await Promise.resolve();
    const token = jwt(15 * 60, "a");
    release({ data: { token } });
    expect(await Promise.all(calls)).toEqual([token, token, token]);
    expect(sdk.token).toHaveBeenCalledTimes(1);
  });

  it("gives null when renewal fails or there is no session, and tries again next time", async () => {
    const { authToken } = await load();
    sdk.token.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await authToken()).toBeNull();
    sdk.token.mockResolvedValueOnce({ data: null });
    expect(await authToken()).toBeNull();
    expect(sdk.token).toHaveBeenCalledTimes(2);
  });

  it("treats a token it can't read as expired", async () => {
    const { authToken } = await load();
    sdk.token.mockResolvedValue({ data: { token: "not-a-jwt" } });
    await authToken();
    await authToken();
    expect(sdk.token).toHaveBeenCalledTimes(2);
  });

  it("forgets the token on sign-out", async () => {
    const { authToken, signOut } = await load();
    sdk.token.mockResolvedValue({ data: { token: jwt(15 * 60, "a") } });
    await authToken();
    await signOut();
    await authToken();
    expect(sdk.token).toHaveBeenCalledTimes(2);
  });
});
