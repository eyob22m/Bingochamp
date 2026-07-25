import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Moon, Sun } from "lucide-react";
import { api } from "../lib/api";
import {
  getApiBase,
  getBuiltInApiBase,
  isLocalhostUrl,
  isNativeApp,
  parseApiBase,
  setApiBase,
  testApiConnection,
} from "../lib/apiBase";
import { setSession } from "../lib/auth";
import { usePermissions } from "../lib/permissions";
import { useTheme } from "../lib/theme";
import { Button, Input, Label } from "../components/ui";

const DEV_LAN_HINT = "http://192.168.1.4:3001";

function resolveNativeServerUrl(): string {
  const builtIn = getBuiltInApiBase();
  if (builtIn) return builtIn;
  const base = getApiBase();
  if (base && !isLocalhostUrl(base)) return base;
  return DEV_LAN_HINT;
}

export function LoginPage() {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const { refresh: refreshPermissions } = usePermissions();
  const isMobile = isNativeApp();
  const [email, setEmail] = useState("admin@bingochamp.com");
  const [password, setPassword] = useState("");
  const [serverUrl, setServerUrl] = useState("");
  const [showServerUrl, setShowServerUrl] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isMobile) {
      const url = resolveNativeServerUrl();
      setApiBase(url);
      return;
    }
    setServerUrl(getApiBase() || getBuiltInApiBase());
    setShowServerUrl(!getApiBase());
  }, [isMobile]);

  const ensureServerReachable = async (): Promise<void> => {
    const url = isMobile ? resolveNativeServerUrl() : parseApiBase(serverUrl);
    if (isMobile && isLocalhostUrl(url)) {
      throw new Error("Server URL is not configured for this app build.");
    }
    setApiBase(url);
    await testApiConnection(url);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      if (!isMobile && showServerUrl) {
        await ensureServerReachable();
      } else if (isMobile) {
        await ensureServerReachable();
      }
      const { token, admin } = await api.login(email, password);
      setSession(token, admin);
      await refreshPermissions();
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-mesh safe-top safe-bottom relative flex min-h-[100dvh] items-center justify-center bg-surface p-4 sm:p-6">
      <button
        type="button"
        onClick={toggle}
        className="admin-icon-btn absolute right-4 top-4"
        aria-label="Toggle theme"
      >
        {theme === "dark" ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
      </button>

      <div className="w-full max-w-md animate-slide-up">
        <div className="rounded-3xl border border-border bg-surface-elevated p-6 shadow-elevated sm:p-10">
          <div className="mb-8 text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-2xl font-extrabold text-primary-fg shadow-glow">
              B
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-heading">Super Admin</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">Bingo Champ Platform Control Center</p>
          </div>

          <form onSubmit={(e) => void submit(e)} className="space-y-5">
            {!isMobile && showServerUrl && (
              <div>
                <Label htmlFor="server">Server URL</Label>
                <Input
                  id="server"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  placeholder={getBuiltInApiBase() || DEV_LAN_HINT}
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  required
                />
                <p className="mt-1.5 text-xs text-muted">
                  Leave blank when using the web admin on the same server.
                </p>
              </div>
            )}
            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="username"
              />
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>
            {error && (
              <div className="rounded-xl border border-error/25 bg-error/10 px-3 py-2.5 text-sm text-error">
                {error}
              </div>
            )}
            <Button type="submit" loading={loading} className="w-full">
              Sign in to dashboard
            </Button>
          </form>
        </div>
        <p className="mt-6 text-center text-xs text-muted">
          Secure access for authorized administrators only
        </p>
      </div>
    </div>
  );
}
