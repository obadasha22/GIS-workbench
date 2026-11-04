import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router";
import peopleFile from "@damascus/shared/fixtures/people.json";
import {
  SAMPLE_CATALOG_KEY,
  readSampleCatalog,
  catalogSeed,
  catalogStore,
  userSchema,
  type Catalog,
  type User,
} from "@damascus/shared";
import { API_BASE, API_MODE, authToken, signOut as endAuthSession } from "../lib/auth";
import { ApiPortalData } from "./api";

export type SessionStatus = "loading" | "authenticated" | "pending" | "blocked" | "unauthenticated";

type PortalSession = {
  user: User | null;
  status: SessionStatus;
  api: ApiPortalData;
  /** Sample mode only: act as a sample user. */
  useSample(id: string): void;
  signOut(): Promise<void>;
  refreshUser(): Promise<User | null>;
};

const PortalSessionContext = createContext<PortalSession | null>(null);

const SAMPLE_USER_KEY = "portal.sampleUser";
export const sampleUsers = peopleFile.users.map((user) => userSchema.parse(user));

function storedSample(): User | null {
  if (API_MODE) return null;
  try {
    const id = localStorage.getItem(SAMPLE_USER_KEY);
    return sampleUsers.find((user) => user.id === id) ?? null;
  } catch {
    return null;
  }
}

/** The catalog the back office saved in this browser; the seed when storage is blocked. */
function sampleCatalog(): Catalog {
  try {
    return readSampleCatalog(localStorage);
  } catch {
    return catalogSeed;
  }
}

function statusOf(user: User | null): SessionStatus {
  if (!user) return "unauthenticated";
  if (user.status === "active") return "authenticated";
  return user.status === "pending" ? "pending" : "blocked";
}

export function PortalSessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(storedSample);
  const [status, setStatus] = useState<SessionStatus>(() =>
    API_MODE ? "loading" : statusOf(storedSample()),
  );
  const api = useMemo(() => new ApiPortalData(API_BASE || "/api/v1", authToken), []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    if (!API_MODE) {
      catalogStore.set(sampleCatalog());
      const sample = storedSample();
      setUser(sample);
      setStatus(statusOf(sample));
      return sample;
    }
    // Without a session there is nothing to ask the API.
    const current = (await authToken()) ? await api.me().catch(() => null) : null;
    setUser(current);
    setStatus(statusOf(current));
    // The team's code lists; until they load (or if they fail) the compiled seed shows.
    if (current?.status === "active")
      void api
        .catalog()
        .then((catalog) => catalogStore.set(catalog))
        .catch(() => undefined);
    return current;
  }, [api]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    if (API_MODE) return;
    const refresh = () => catalogStore.set(sampleCatalog());
    const storageChanged = (event: StorageEvent) => {
      if (event.key === SAMPLE_CATALOG_KEY || event.key === null) refresh();
    };
    window.addEventListener("storage", storageChanged);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", storageChanged);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const useSample = useCallback((id: string) => {
    try {
      localStorage.setItem(SAMPLE_USER_KEY, id);
    } catch {
      // Blocked storage: sample mode has nothing else to remember it with.
    }
    const sample = sampleUsers.find((candidate) => candidate.id === id) ?? null;
    setUser(sample);
    setStatus(statusOf(sample));
  }, []);

  const signOut = useCallback(async () => {
    try {
      localStorage.removeItem(SAMPLE_USER_KEY);
    } catch {
      // Blocked storage: nothing was stored.
    }
    await endAuthSession();
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  return (
    <PortalSessionContext.Provider value={{ user, status, api, useSample, signOut, refreshUser }}>
      {children}
    </PortalSessionContext.Provider>
  );
}

export function usePortalSession(): PortalSession {
  const ctx = useContext(PortalSessionContext);
  if (!ctx) throw new Error("no_portal_session");
  return ctx;
}

export function RequireMember({ children }: { children: React.ReactNode }) {
  const { status } = usePortalSession();

  if (status === "loading") {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (status === "pending" || status === "blocked") {
    return <Navigate to="/pending" replace />;
  }

  if (status === "unauthenticated") {
    return <Navigate to="/sign-in" replace />;
  }

  return <>{children}</>;
}
