import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { hasAccess, type AccessLevel, type User } from "@damascus/shared";
import { BackOfficeError, SampleBackOffice, sampleUsers, type ErrorCode } from "./data/store";

// Who is using the back office. Until Neon Auth is wired (Phase 3) development builds pick a
// sample user per role with the role switcher; production builds have no user.

/** Sample staff and agent users the role switcher offers, highest role first. */
export const devUsers = sampleUsers.filter((user) => user.role !== "member" && user.role !== null);
const DEV_USER_KEY = "admin.devUser";

function storedDevUser(): User | null {
  if (!import.meta.env.DEV) return null;
  let id: string | null = null;
  try {
    id = localStorage.getItem(DEV_USER_KEY);
  } catch {
    // Blocked storage: use the default user.
  }
  return devUsers.find((user) => user.id === id) ?? devUsers[0] ?? null;
}

type Session = {
  user: User | null;
  /** The data layer; every page reads and writes through it. */
  data: SampleBackOffice;
  /** Bumped after every write, so pages read again. */
  revision: number;
  changed(): void;
  switchUser(id: string): void;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState(storedDevUser);
  const [revision, setRevision] = useState(0);
  const current = useCurrent(user);
  const [data] = useState(() => new SampleBackOffice(() => current.user, localStorage));
  const changed = useCallback(() => setRevision((r) => r + 1), []);
  const switchUser = useCallback(
    (id: string) => {
      const next = devUsers.find((u) => u.id === id) ?? null;
      try {
        if (next) localStorage.setItem(DEV_USER_KEY, next.id);
      } catch {
        // Blocked storage: the choice lasts for this visit.
      }
      setUser(next);
      changed();
    },
    [changed],
  );
  return (
    <SessionContext.Provider value={{ user, data, revision, changed, switchUser }}>
      {children}
    </SessionContext.Provider>
  );
}

/** A stable object holding the latest user, for the data layer's getter. */
function useCurrent(user: User | null) {
  const [holder] = useState(() => ({ user }));
  holder.user = user;
  return holder;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("no_session");
  return session;
}

export function useCan(level: AccessLevel): boolean {
  const { user } = useSession();
  return Boolean(user && hasAccess(user, level));
}

type Loaded<T> = { data: T | undefined; error: ErrorCode | null };

/** Runs a read on the data layer, again after every write and user switch. */
export function useLoad<T>(read: (data: SampleBackOffice) => Promise<T>, deps: unknown[]) {
  const session = useSession();
  const [state, setState] = useState<Loaded<T>>({ data: undefined, error: null });
  useEffect(() => {
    let live = true;
    read(session.data).then(
      (data) => live && setState({ data, error: null }),
      (error: unknown) => live && setState({ data: undefined, error: errorCode(error) }),
    );
    return () => {
      live = false;
    };
  }, [session.data, session.revision, session.user, ...deps]);
  return state;
}

export function errorCode(error: unknown): ErrorCode {
  return error instanceof BackOfficeError ? error.code : "invalid_input";
}
