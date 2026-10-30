import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { hasAccess, type AccessLevel, type User } from "@damascus/shared";
import {
  BackOfficeError,
  SampleBackOffice,
  sampleUsers,
  type BackOffice,
  type ErrorCode,
} from "./data/store";
import { ApiBackOffice } from "./data/api";

// Who is using the back office. In development without a live token, builds pick a sample user
// per role with the role switcher; with a token or in production, they use the live API.

/** Sample staff and agent users the role switcher offers, highest role first. */
export const devUsers = sampleUsers.filter((user) => user.role !== "member" && user.role !== null);
const DEV_USER_KEY = "admin.devUser";
export const AUTH_TOKEN_KEY = "admin.token";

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

function storedToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

type Session = {
  user: User | null;
  token: string | null;
  /** The data layer; every page reads and writes through it. */
  data: BackOffice;
  /** Bumped after every write, so pages read again. */
  revision: number;
  changed(): void;
  switchUser(id: string): void;
  signIn(token: string, user: User): void;
  signOut(): void;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(storedToken);
  const [user, setUser] = useState<User | null>(() => (storedToken() ? null : storedDevUser()));
  const [revision, setRevision] = useState(0);
  const current = useCurrent(user);

  const sampleData = useMemo(
    () => new SampleBackOffice(() => current.user, localStorage),
    [current],
  );
  const apiData = useMemo(() => new ApiBackOffice("/api/v1", () => token), [token]);
  const data: BackOffice = token ? apiData : sampleData;

  const changed = useCallback(() => setRevision((r) => r + 1), []);

  useEffect(() => {
    if (!token) return;
    let live = true;
    apiData.me().then(
      (u) => {
        if (live) setUser(u);
      },
      () => {
        if (live) {
          try {
            localStorage.removeItem(AUTH_TOKEN_KEY);
          } catch {
            // ignore
          }
          setToken(null);
          setUser(storedDevUser());
        }
      },
    );
    return () => {
      live = false;
    };
  }, [token, apiData]);

  const switchUser = useCallback(
    (id: string) => {
      const next = devUsers.find((u) => u.id === id) ?? null;
      try {
        if (next) localStorage.setItem(DEV_USER_KEY, next.id);
        localStorage.removeItem(AUTH_TOKEN_KEY);
      } catch {
        // Blocked storage: the choice lasts for this visit.
      }
      setToken(null);
      setUser(next);
      changed();
    },
    [changed],
  );

  const signIn = useCallback(
    (newToken: string, newUser: User) => {
      try {
        localStorage.setItem(AUTH_TOKEN_KEY, newToken);
      } catch {
        // ignore
      }
      setToken(newToken);
      setUser(newUser);
      changed();
    },
    [changed],
  );

  const signOut = useCallback(() => {
    try {
      localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {
      // ignore
    }
    setToken(null);
    setUser(storedDevUser());
    changed();
  }, [changed]);

  return (
    <SessionContext.Provider
      value={{ user, token, data, revision, changed, switchUser, signIn, signOut }}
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
