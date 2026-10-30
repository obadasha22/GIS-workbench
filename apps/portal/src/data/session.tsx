import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router";
import type { User } from "@damascus/shared";
import { ApiPortalData } from "./api";

export const PORTAL_TOKEN_KEY = "portal.token";

export type SessionStatus = "loading" | "authenticated" | "pending" | "unauthenticated";

type PortalSession = {
  user: User | null;
  token: string | null;
  status: SessionStatus;
  api: ApiPortalData;
  signIn(token: string, user?: User): Promise<void>;
  signOut(): void;
  refreshUser(): Promise<User | null>;
};

const PortalSessionContext = createContext<PortalSession | null>(null);

function storedToken(): string | null {
  try {
    return localStorage.getItem(PORTAL_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function PortalSessionProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(storedToken);
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SessionStatus>(() => (storedToken() ? "loading" : "unauthenticated"));

  const api = useMemo(() => new ApiPortalData("/api/v1", () => token), [token]);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    if (!token) {
      setUser(null);
      setStatus("unauthenticated");
      return null;
    }
    try {
      const u = await api.me();
      setUser(u);
      if (u.status === "active") {
        setStatus("authenticated");
      } else if (u.status === "pending") {
        setStatus("pending");
      } else {
        setStatus("unauthenticated");
      }
      return u;
    } catch (err: unknown) {
      const msg = (err as Error).message;
      if (msg === "not_approved") {
        setStatus("pending");
      } else {
        setStatus("unauthenticated");
      }
      return null;
    }
  }, [token, api]);

  useEffect(() => {
    if (!token) {
      setStatus("unauthenticated");
      return;
    }
    let live = true;
    refreshUser().then((u) => {
      if (!live) return;
      if (!u && status === "loading") {
        // failed to fetch me
      }
    });
    return () => {
      live = false;
    };
  }, [token, refreshUser]);

  const signIn = useCallback(
    async (newToken: string, directUser?: User) => {
      try {
        localStorage.setItem(PORTAL_TOKEN_KEY, newToken);
      } catch {
        // ignore
      }
      setToken(newToken);
      if (directUser) {
        setUser(directUser);
        setStatus(directUser.status === "active" ? "authenticated" : "pending");
      } else {
        setStatus("loading");
        const client = new ApiPortalData("/api/v1", () => newToken);
        try {
          const u = await client.me();
          setUser(u);
          setStatus(u.status === "active" ? "authenticated" : "pending");
        } catch (err: unknown) {
          if ((err as Error).message === "not_approved") {
            setStatus("pending");
          } else {
            setStatus("unauthenticated");
            throw err;
          }
        }
      }
    },
    [],
  );

  const signOut = useCallback(() => {
    try {
      localStorage.removeItem(PORTAL_TOKEN_KEY);
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  return (
    <PortalSessionContext.Provider
      value={{ user, token, status, api, signIn, signOut, refreshUser }}
    >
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

  if (status === "pending") {
    return <Navigate to="/pending" replace />;
  }

  if (status === "unauthenticated") {
    return <Navigate to="/sign-in" replace />;
  }

  return <>{children}</>;
}
