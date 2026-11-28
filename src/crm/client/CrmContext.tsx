import React, { createContext, useContext, useState, useEffect, useCallback } from "react";

export interface CrmUser {
  id: string;
  businessId: string;
  email: string;
  displayName: string;
  role: "platform_owner" | "business_admin" | "sales_manager" | "sales_rep";
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

interface CrmContextType {
  user: CrmUser | null;
  csrfToken: string;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
}

const CrmContext = createContext<CrmContextType | undefined>(undefined);

export function CrmProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<CrmUser | null>(null);
  const [csrfToken, setCsrfToken] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const apiFetch = useCallback(
    async (url: string, options: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(options.headers || {});
      if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
        headers.set("Content-Type", "application/json");
      }
      if (csrfToken && options.method && !["GET", "HEAD", "OPTIONS"].includes(options.method.toUpperCase())) {
        headers.set("X-CRM-CSRF", csrfToken);
      }
      const response = await fetch(url, {
        ...options,
        headers,
        credentials: "include",
      });
      if (response.status === 401 && !url.includes("/login")) {
        setUser(null);
        setCsrfToken("");
      }
      return response;
    },
    [csrfToken],
  );

  const checkAuth = useCallback(async () => {
    try {
      const res = await fetch("/api/crm/me", { credentials: "include" });
      if (res.ok) {
        const data = (await res.json()) as { user: CrmUser; csrfToken: string };
        setUser(data.user);
        setCsrfToken(data.csrfToken);
      } else {
        setUser(null);
        setCsrfToken("");
      }
    } catch {
      setUser(null);
      setCsrfToken("");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const login = async (email: string, password: string) => {
    try {
      const res = await fetch("/api/crm/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      if (res.ok) {
        const data = (await res.json()) as { user: CrmUser; csrfToken: string };
        setUser(data.user);
        setCsrfToken(data.csrfToken);
        return { success: true };
      }
      const err = (await res.json()) as { error?: string };
      return { success: false, error: err.error || "Login failed" };
    } catch {
      return { success: false, error: "Network error during login" };
    }
  };

  const logout = async () => {
    try {
      await fetch("/api/crm/logout", {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { "X-CRM-CSRF": csrfToken } : {},
      });
    } finally {
      setUser(null);
      setCsrfToken("");
    }
  };

  return (
    <CrmContext.Provider value={{ user, csrfToken, loading, login, logout, apiFetch }}>
      {children}
    </CrmContext.Provider>
  );
}

export function useCrm() {
  const ctx = useContext(CrmContext);
  if (!ctx) throw new Error("useCrm must be used within a CrmProvider");
  return ctx;
}
