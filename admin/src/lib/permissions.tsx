import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { api } from "./api";
import { clearSession, getAdmin, getToken, type AdminUser } from "./auth";
import { LoadingPage } from "../components/ui";

interface PermissionsContextValue {
  admin: AdminUser | null;
  permissions: string[];
  loading: boolean;
  can: (permission: string) => boolean;
  refresh: () => Promise<void>;
}

const PermissionsContext = createContext<PermissionsContextValue | null>(null);

function matchPermission(granted: string[], required: string): boolean {
  if (granted.includes("*")) return true;
  if (granted.includes(required)) return true;
  const [group, action] = required.split(".");
  if (granted.includes(`${group}.*`)) return true;
  if (granted.includes("*.read") && action === "read") return true;
  return false;
}

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<AdminUser | null>(() => getAdmin());
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setAdmin(null);
      setPermissions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await api.me();
      setAdmin(data.admin as AdminUser);
      setPermissions(data.permissions);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      const authFailed =
        /invalid or expired session|authentication required|please sign in again/i.test(message) ||
        !getToken();
      if (authFailed) {
        clearSession();
        setAdmin(null);
        setPermissions([]);
      } else {
        setAdmin(getAdmin());
        setPermissions([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onAuth = () => void refresh();
    window.addEventListener("bingo-admin-auth-changed", onAuth);
    return () => window.removeEventListener("bingo-admin-auth-changed", onAuth);
  }, [refresh]);

  const can = useCallback(
    (permission: string) => matchPermission(permissions, permission),
    [permissions]
  );

  return (
    <PermissionsContext.Provider value={{ admin, permissions, loading, can, refresh }}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissions() {
  const ctx = useContext(PermissionsContext);
  if (!ctx) throw new Error("usePermissions outside provider");
  return ctx;
}

export function RequirePermission({
  permission,
  children,
}: {
  permission: string;
  children: ReactNode;
}) {
  const { can, loading } = usePermissions();
  if (loading) return <LoadingPage />;
  if (!can(permission)) {
    return (
      <div className="admin-card py-16 text-center">
        <p className="text-lg font-semibold text-fg">Access denied</p>
        <p className="mt-1 text-sm text-muted">You do not have permission to view this section.</p>
      </div>
    );
  }
  return <>{children}</>;
}

export function PermRoute({
  permission,
  children,
}: {
  permission: string;
  children: ReactNode;
}) {
  const { can, loading } = usePermissions();
  if (loading) return <LoadingPage />;
  if (!can(permission)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function PermRouteAny({
  permissions,
  children,
}: {
  permissions: string[];
  children: ReactNode;
}) {
  const { can, loading } = usePermissions();
  if (loading) return <LoadingPage />;
  if (!permissions.some((p) => can(p))) return <Navigate to="/" replace />;
  return <>{children}</>;
}
