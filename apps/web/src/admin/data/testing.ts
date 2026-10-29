import type { User } from "@damascus/shared";
import { SampleBackOffice, sampleUsers, type StorageLike } from "./store";

/** A Storage in memory, for tests. */
export function memoryStorage(): StorageLike & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

export function sampleUser(role: User["role"]): User {
  return sampleUsers.find((user) => user.role === role)!;
}

/** A data layer over fresh sample data, acting as `role` until `as` switches it. */
export function testBackOffice(role: User["role"], storage = memoryStorage()) {
  let user: User | null = sampleUser(role);
  let tick = 0;
  // Each write is one second after the last, so "newest first" is deterministic.
  const clock = () => new Date(Date.UTC(2026, 9, 29, 9, 0, tick++));
  const data = new SampleBackOffice(() => user, storage, clock);
  return {
    data,
    storage,
    as(next: User["role"] | null) {
      user = next ? sampleUser(next) : null;
    },
  };
}
