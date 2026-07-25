import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Gamepad2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Shield,
  Sun,
  UserCog,
  UserPlus,
  Users,
  DoorOpen,
  X,
  Smartphone,
  Download,
  Mic2,
  MessageSquare,
  Languages,
} from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../lib/utils";
import { useTheme } from "../lib/theme";
import { clearSession } from "../lib/auth";
import { api } from "../lib/api";
import {
  checkAdminApkAvailable,
  fetchRemoteApkInfo,
  getLocalAppVersion,
  isUpdateAvailable,
  openAppUpdate,
  type RemoteApkInfo,
} from "../lib/mobileApk";
import { isNativeApp } from "../lib/apiBase";
import { useToast } from "../lib/toast";
import { usePermissions } from "../lib/permissions";

const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard, perm: "*.read" },
  { to: "/monitoring", label: "Live Monitor", icon: Activity, perm: "monitor.read" },
  { to: "/games", label: "Games", icon: Gamepad2, perm: "games.read" },
  { to: "/rooms", label: "Rooms", icon: DoorOpen, perm: "rooms.read" },
  { to: "/users", label: "Players", icon: Users, perm: "users.read" },
  { to: "/registrations", label: "Registrations", icon: UserPlus, perm: "users.read" },
  { to: "/analytics", label: "Finance", icon: BarChart3, permAny: ["analytics.read", "wallet.read"] as const },
  { to: "/sms-gateway", label: "SMS Gateway", icon: Smartphone, perm: "wallet.read" },
  { to: "/voice-editor", label: "Voice Editor", icon: Mic2, perm: "games.read" },
  { to: "/editor", label: "Editor", icon: Languages, perm: "*.read" },
  { to: "/messaging", label: "Messaging", icon: MessageSquare, perm: "broadcast.read" },
  { to: "/bots", label: "Bot Management", icon: Bot, perm: "games.read" },
  { to: "/history", label: "Game History", icon: History, perm: "games.read" },

  { to: "/security", label: "Security", icon: Shield, perm: "*.read" },
  { to: "/notifications", label: "Notifications", icon: Bell, perm: "*.read" },
  { to: "/settings", label: "Settings", icon: Settings, perm: "*.read" },
  { to: "/admins", label: "Administrators", icon: UserCog, perm: "*.read" },
  { to: "/activity", label: "Activity Logs", icon: ClipboardList, perm: "*.read", hidden: true as const },
];

export function DashboardLayout() {
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const { push } = useToast();
  const { admin, can } = usePermissions();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebar-collapsed") === "1");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifCount, setNotifCount] = useState(0);
  const [apkReady, setApkReady] = useState(false);
  const [apkDownloading, setApkDownloading] = useState(false);
  const [remoteApk, setRemoteApk] = useState<RemoteApkInfo | null>(null);
  const isMobileApp = isNativeApp();
  const localVersion = getLocalAppVersion();
  const updateAvailable = isUpdateAvailable(remoteApk);

  useEffect(() => {
    localStorage.setItem("sidebar-collapsed", collapsed ? "1" : "0");
  }, [collapsed]);

  useEffect(() => {
    const load = () =>
      void api.notifications().then((items) => {
        const list = items as { level: string }[];
        setNotifCount(list.filter((n) => n.level !== "info").length);
      }).catch(() => setNotifCount(0));
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const refreshApk = () =>
      void fetchRemoteApkInfo()
        .then((info) => {
          setRemoteApk(info);
          setApkReady(Boolean(info?.ready));
        })
        .catch(() => {
          setRemoteApk(null);
          void checkAdminApkAvailable().then(setApkReady);
        });
    refreshApk();
    const id = setInterval(refreshApk, 60000);
    return () => clearInterval(id);
  }, []);

  const handleDownloadApk = async () => {
    setApkDownloading(true);
    try {
      const result = await openAppUpdate();
      push(
        "success",
        isMobileApp
          ? result.updateAvailable
            ? `Downloading v${result.remote?.versionName ?? "latest"} — install when prompted`
            : "Opening latest APK — install when prompted"
          : "APK download started"
      );
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Download failed");
    } finally {
      setApkDownloading(false);
    }
  };

  const logout = async () => {
    try { await api.logout(); } catch { /* ignore */ }
    clearSession();
    navigate("/login");
  };

  const navItems = NAV.filter((item) => {
    if ("hidden" in item && item.hidden) return false;
    if ("permAny" in item && item.permAny) return item.permAny.some((p) => can(p));
    return can(item.perm);
  });

  const SidebarContent = ({ mobile = false }: { mobile?: boolean }) => (
    <>
      <div className={cn("flex h-[4.25rem] items-center border-b border-border", collapsed && !mobile ? "justify-center px-2" : "gap-3 px-4")}>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary font-extrabold text-primary-fg shadow-glow">
          B
        </div>
        {(!collapsed || mobile) && (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-heading">Bingo Champ</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Super Admin</p>
          </div>
        )}
        {mobile && (
          <button type="button" className="admin-icon-btn ml-auto" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            onClick={() => mobile && setMobileOpen(false)}
            title={collapsed && !mobile ? label : undefined}
            className={({ isActive }) =>
              cn(
                "admin-nav-item",
                collapsed && !mobile ? "justify-center px-2.5" : "",
                isActive && "admin-nav-item-active"
              )
            }
          >
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {(!collapsed || mobile) && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>
      {(!collapsed || mobile) && (
        <div className="border-t border-border p-3">
          <div className="rounded-xl bg-surface-muted/80 p-3">
            <p className="text-xs font-semibold text-heading">{admin?.name ?? "Admin"}</p>
            <p className="mt-0.5 truncate text-[11px] leading-relaxed text-muted">{admin?.email}</p>
            {isMobileApp ? (
              <>
                <p className="mt-2 text-[11px] text-muted">
                  App v{localVersion.versionName}
                  {remoteApk?.ready
                    ? ` · Server v${remoteApk.versionName}`
                    : ""}
                  {updateAvailable ? " · update available" : ""}
                </p>
                <button
                  type="button"
                  disabled={!apkReady || apkDownloading}
                  onClick={() => void handleDownloadApk()}
                  title="Download and install the latest admin APK"
                  className={cn(
                    "mt-2 flex min-h-touch w-full items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition sm:text-sm",
                    apkReady
                      ? updateAvailable
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                        : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15"
                      : "cursor-not-allowed border-border bg-surface-muted text-subtle opacity-70"
                  )}
                >
                  {apkDownloading ? (
                    <Smartphone className="h-4 w-4 animate-pulse" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {apkDownloading
                    ? "Downloading…"
                    : updateAvailable
                      ? "Update app"
                      : "Check / reinstall app"}
                </button>
              </>
            ) : (
            <button
              type="button"
              disabled={!apkReady || apkDownloading}
              onClick={() => void handleDownloadApk()}
              title={
                apkReady
                  ? "Install admin dashboard on Android"
                  : "Mobile APK not found on server"
              }
              className={cn(
                "mt-3 flex min-h-touch w-full items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition sm:text-sm",
                apkReady
                  ? "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15"
                  : "cursor-not-allowed border-border bg-surface-muted text-subtle opacity-70"
              )}
            >
              {apkDownloading ? (
                <Smartphone className="h-4 w-4 animate-pulse" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {apkReady ? "Download mobile app" : "Mobile app (not built)"}
            </button>
            )}
            {mobile && (
              <button
                type="button"
                onClick={() => void logout()}
                className="mt-2 flex min-h-touch w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-3 py-2.5 text-sm font-semibold text-muted transition hover:bg-surface-muted hover:text-fg"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="admin-mesh flex min-h-screen bg-surface">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-surface-elevated/98 shadow-soft lg:flex",
          collapsed ? "w-[4.5rem]" : "w-64"
        )}
      >
        <SidebarContent />
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="absolute -right-3.5 top-[5.5rem] flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface-elevated text-muted shadow-card transition hover:border-primary/30 hover:text-primary"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="safe-top safe-bottom absolute inset-y-0 left-0 flex w-[min(88vw,20rem)] animate-slide-in-right flex-col border-r border-border bg-surface-elevated shadow-elevated">
            <SidebarContent mobile />
          </aside>
        </div>
      )}

      <div className={cn("flex min-h-[100dvh] flex-1 flex-col transition-[padding] duration-200", collapsed ? "lg:pl-[4.5rem]" : "lg:pl-64")}>
        <header className="safe-top sticky top-0 z-20 flex min-h-[3.75rem] items-center gap-2 border-b border-border bg-surface-overlay px-3 sm:gap-3 sm:px-6">
          <button type="button" className="admin-icon-btn lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 sm:flex-none">
            <p className="truncate text-sm font-semibold tracking-tight text-heading sm:text-base">Platform Control</p>
            <p className="hidden text-xs leading-relaxed text-muted sm:block">Real-money Bingo operations</p>
          </div>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => navigate("/notifications")}
              className="admin-icon-btn relative"
              aria-label="Notifications"
            >
              <Bell className="h-5 w-5" />
              {notifCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-error px-1 text-[10px] font-bold text-white shadow-soft">
                  {notifCount > 9 ? "9+" : notifCount}
                </span>
              )}
            </button>
            <button type="button" onClick={toggle} className="admin-icon-btn" aria-label="Toggle theme">
              {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => navigate("/profile")}
              className="flex min-h-touch items-center gap-2 rounded-xl border border-border bg-surface-elevated px-2 py-1.5 shadow-soft transition hover:border-secondary/35"
              aria-label="Profile"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-muted text-xs font-bold text-primary">
                {admin?.name?.charAt(0) ?? "A"}
              </span>
              <span className="hidden max-w-[8rem] truncate text-sm font-medium text-heading md:inline">{admin?.name}</span>
            </button>
          </div>
        </header>
        <main className="safe-bottom admin-page flex-1 p-3 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
