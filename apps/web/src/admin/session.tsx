import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { catalogStore, hasAccess, type AccessLevel, type User } from "@damascus/shared";
import {
  BackOfficeError,
  SampleBackOffice,
  sampleUsers,
  type BackOffice,
  type ErrorCode,
} from "./data/store";
import { ApiBackOffice } from "./data/api";
import { API_BASE, API_MODE, authToken, signOut as endAuthSession } from "../lib/auth";

// Who is using the back office. With an API (`VITE_API_URL`) the signed-in Neon Auth user; without
// one, in development, a sample user per role from the role switcher.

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
  /** The API hasn't said who this is yet. */
  loading: boolean;
  /** The data layer; every page reads and writes through it. */
  data: BackOffice;
  /** Bumped after every write, so pages read again. */
  revision: number;
  changed(): void;
  switchUser(id: string): void;
  signOut(): Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => (API_MODE ? null : storedDevUser()));
  const [loading, setLoading] = useState(API_MODE);
  const [revision, setRevision] = useState(0);
  const current = useCurrent(user);

  const data: BackOffice = useMemo(
    () =>
      API_MODE
        ? new ApiBackOffice(API_BASE, authToken)
        : new SampleBackOffice(() => current.user, localStorage),
    [current],
  );

  const changed = useCallback(() => setRevision((r) => r + 1), []);

  useEffect(() => {
    if (!API_MODE) return;
    let live = true;
    // Refused or signed out: no user, and the layout offers signing in.
    void data
      .me()
      .catch(() => null)
      .then((me) => {
        if (!live) return;
        setUser(me);
        setLoading(false);
        // The team's code lists; until they load (or if they fail) the compiled seed shows.
        if (me)
          void data
            .catalog()
            .then((catalog) => catalogStore.set(catalog))
            .catch(() => undefined);
      });
    return () => {
      live = false;
    };
  }, [data]);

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

  const signOut = useCallback(async () => {
    await endAuthSession();
    window.location.assign("/");
  }, []);

  return (
    <SessionContext.Provider
      value={{ user, loading, data, revision, changed, switchUser, signOut }}
    >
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
export function useLoad<T>(read: (data: BackOffice) => Promise<T>, deps: unknown[]) {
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
