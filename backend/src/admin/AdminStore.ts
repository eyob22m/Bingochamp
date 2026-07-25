import { createHash, randomBytes } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type {
  AdminSession,
  AdminUser,
  AuditLogEntry,
  PlatformSettings,
  SecurityEvent,
  SuspendedUser,
} from "./types.js";
import { getSettingsService } from "../settings/index.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "admin-store.json");

interface PersistedAdminStore {
  admins: AdminUser[];
  sessions: AdminSession[];
  auditLogs: AuditLogEntry[];
  securityEvents: SecurityEvent[];
  suspendedUsers: SuspendedUser[];
}

function hashPassword(password: string): string {
  return createHash("sha256").update(password).digest("hex");
}

function defaultAdminPasswordHash(bootstrapPassword: string): string {
  return hashPassword(bootstrapPassword);
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now()}_${randomBytes(4).toString("hex")}`;
}

/** Stable key so the same incident is not logged repeatedly on SMS/API retries. */
export function fraudAlertFingerprint(message: string, playerId?: string): string {
  const normalized = message
    .toLowerCase()
    .replace(/gateway\s+[a-z0-9_-]+/gi, "gateway")
    .replace(/\b\d{10,15}\b/g, "#id")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
  return `${playerId ?? ""}|${normalized}`;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export class AdminStore {
  private store: PersistedAdminStore;
  private securityEventHook?: (event: SecurityEvent) => void;
  private lastSessionPersistAt = 0;

  setSecurityEventHook(hook: ((event: SecurityEvent) => void) | undefined): void {
    this.securityEventHook = hook;
  }

  constructor(bootstrapPassword: string) {
    mkdirSync(DATA_DIR, { recursive: true });
    if (existsSync(STORE_FILE)) {
      const parsed = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedAdminStore & {
        settings?: Partial<PlatformSettings>;
      };
      if (parsed.settings) {
        getSettingsService().migrateLegacyIfEmpty(parsed.settings);
      }
      const { settings: _s, ...rest } = parsed as PersistedAdminStore & { settings?: unknown };
      this.store = {
        admins: rest.admins ?? [],
        sessions: rest.sessions ?? [],
        auditLogs: rest.auditLogs ?? [],
        securityEvents: rest.securityEvents ?? [],
        suspendedUsers: rest.suspendedUsers ?? [],
      };
    } else {
      this.store = {
        admins: [
          {
            id: "admin_super",
            email: "admin@bingochamp.com",
            name: "Super Admin",
            role: "super_admin",
            passwordHash: defaultAdminPasswordHash(bootstrapPassword),
            active: true,
            createdAt: Date.now(),
            lastLoginAt: null,
          },
        ],
        sessions: [],
        auditLogs: [],
        securityEvents: [],
        suspendedUsers: [],
      };
      this.persist();
    }
  }

  private persist(): void {
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  getSettings(): PlatformSettings {
    return getSettingsService().getSettings();
  }

  getMissingSettingsKeys(): string[] {
    return getSettingsService().getMissingKeys();
  }

  updateSettings(patch: Partial<PlatformSettings>, actor: string): PlatformSettings {
    return getSettingsService().setPatch(patch, actor, "admin");
  }

  login(email: string, password: string, ip?: string): { token: string; admin: Omit<AdminUser, "passwordHash"> } | null {
    const admin = this.store.admins.find((a) => a.email === email && a.active);
    if (!admin || admin.passwordHash !== hashPassword(password)) {
      this.recordFailedLogin(email, ip);
      return null;
    }

    admin.lastLoginAt = Date.now();
    const token = randomBytes(32).toString("hex");
    this.store.sessions.push({
      token,
      adminId: admin.id,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
    this.store.sessions = this.store.sessions.filter((s) => s.expiresAt > Date.now()).slice(-200);

    this.addSecurityEvent({
      type: "login",
      severity: "low",
      message: `${admin.email} logged in`,
      adminId: admin.id,
      ip,
      createdAt: Date.now(),
    });

    this.persist();
    const { passwordHash: _, ...safe } = admin;
    return { token, admin: safe };
  }

  private recordFailedLogin(email: string, ip?: string): void {
    this.addSecurityEvent({
      type: "failed_login",
      severity: "medium",
      message: `Failed login attempt for ${email}${ip ? ` from ${ip}` : ""}`,
      ip,
      createdAt: Date.now(),
    });
    if (ip) this.checkLoginRateLimit(ip);
  }

  private checkLoginRateLimit(ip: string): void {
    const windowMs = 15 * 60 * 1000;
    const threshold = 5;
    const since = Date.now() - windowMs;
    const recentFailures = this.store.securityEvents.filter(
      (e) => e.type === "failed_login" && e.ip === ip && e.createdAt > since
    );
    if (recentFailures.length < threshold) return;
    const alreadyLogged = this.store.securityEvents.some(
      (e) => e.type === "rate_limit" && e.ip === ip && e.createdAt > since
    );
    if (alreadyLogged) return;
    this.addSecurityEvent({
      type: "rate_limit",
      severity: "high",
      message: `Rate limit triggered for ${ip} (${recentFailures.length} failed logins in 15 min)`,
      ip,
      createdAt: Date.now(),
    });
  }

  getSecurityCenterData() {
    const events = this.getSecurityEvents(200);
    return {
      loginHistory: events.filter((e) => e.type === "login" || e.type === "failed_login"),
      fraudAlerts: events.filter((e) => e.type === "fraud_alert"),
      suspiciousActivity: events.filter(
        (e) =>
          e.type === "failed_login" ||
          (e.severity === "high" && e.type !== "suspension" && e.type !== "rate_limit")
      ),
      rateLimitEvents: events.filter((e) => e.type === "rate_limit"),
      events,
      auditLogs: this.getAuditLogs(100),
      suspended: this.listSuspended(),
    };
  }

  validateSession(token: string): AdminUser | null {
    const now = Date.now();
    const session = this.store.sessions.find((s) => s.token === token && s.expiresAt > now);
    if (!session) return null;
    const admin = this.store.admins.find((a) => a.id === session.adminId && a.active) ?? null;
    if (!admin) return null;

    // Sliding expiry: keep active admins signed in while they use the panel.
    const nextExpiry = now + SESSION_TTL_MS;
    if (nextExpiry - session.expiresAt > SESSION_TOUCH_INTERVAL_MS) {
      session.expiresAt = nextExpiry;
      if (now - this.lastSessionPersistAt > SESSION_TOUCH_INTERVAL_MS) {
        this.lastSessionPersistAt = now;
        this.persist();
      }
    }
    return admin;
  }

  logout(token: string): void {
    this.store.sessions = this.store.sessions.filter((s) => s.token !== token);
    this.persist();
  }

  listAdmins(): Omit<AdminUser, "passwordHash">[] {
    return this.store.admins.map(({ passwordHash: _, ...a }) => a);
  }

  createAdmin(params: {
    email: string;
    name: string;
    role: AdminUser["role"];
    password: string;
  }): Omit<AdminUser, "passwordHash"> {
    if (this.store.admins.some((a) => a.email === params.email)) {
      throw new Error("Email already exists.");
    }
    const admin: AdminUser = {
      id: newId("adm"),
      email: params.email,
      name: params.name,
      role: params.role,
      passwordHash: hashPassword(params.password),
      active: true,
      createdAt: Date.now(),
      lastLoginAt: null,
    };
    this.store.admins.push(admin);
    this.persist();
    const { passwordHash: _, ...safe } = admin;
    return safe;
  }

  updateAdmin(id: string, patch: Partial<Pick<AdminUser, "name" | "role" | "active" | "email">>): void {
    const admin = this.store.admins.find((a) => a.id === id);
    if (!admin) throw new Error("Admin not found.");
    if (patch.email !== undefined) {
      const email = patch.email.trim();
      if (!email.includes("@")) throw new Error("Enter a valid email address.");
      if (this.store.admins.some((a) => a.id !== id && a.email.toLowerCase() === email.toLowerCase())) {
        throw new Error("Email already exists.");
      }
      admin.email = email;
    }
    const { email: _email, ...rest } = patch;
    Object.assign(admin, rest);
    this.persist();
  }

  changeCredentials(
    adminId: string,
    params: { currentPassword: string; email?: string; newPassword?: string }
  ): Omit<AdminUser, "passwordHash"> {
    const admin = this.store.admins.find((a) => a.id === adminId && a.active);
    if (!admin) throw new Error("Admin not found.");
    if (admin.passwordHash !== hashPassword(params.currentPassword)) {
      throw new Error("Current password is incorrect.");
    }

    const nextEmail = params.email?.trim();
    const previousEmail = admin.email;
    const emailChanging = Boolean(nextEmail && nextEmail.toLowerCase() !== admin.email.toLowerCase());
    const passwordChanging = Boolean(params.newPassword);

    if (!emailChanging && !passwordChanging) {
      throw new Error("Enter a new email or password.");
    }

    if (emailChanging && nextEmail) {
      if (!nextEmail.includes("@")) throw new Error("Enter a valid email address.");
      if (this.store.admins.some((a) => a.id !== adminId && a.email.toLowerCase() === nextEmail.toLowerCase())) {
        throw new Error("Email already in use.");
      }
      admin.email = nextEmail;
    }

    if (passwordChanging && params.newPassword) {
      if (params.newPassword.length < 6) throw new Error("Password must be at least 6 characters.");
      admin.passwordHash = hashPassword(params.newPassword);
    }

    const emailCfg = this.getSettings().emailNotifications;
    if (
      emailChanging &&
      (!emailCfg.recipientEmail ||
        emailCfg.recipientEmail.toLowerCase() === previousEmail.toLowerCase())
    ) {
      getSettingsService().setPatch(
        {
          emailNotifications: {
            ...emailCfg,
            recipientEmail: admin.email,
          },
        },
        admin.email,
        "admin"
      );
    }

    this.persist();
    const { passwordHash: _, ...safe } = admin;
    return safe;
  }

  resetAdminPassword(id: string, password: string): void {
    const admin = this.store.admins.find((a) => a.id === id);
    if (!admin) throw new Error("Admin not found.");
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");
    admin.passwordHash = hashPassword(password);
    this.persist();
  }

  addAudit(entry: Omit<AuditLogEntry, "id" | "createdAt">): AuditLogEntry {
    const log: AuditLogEntry = { ...entry, id: newId("aud"), createdAt: Date.now() };
    this.store.auditLogs.unshift(log);
    this.store.auditLogs = this.store.auditLogs.slice(0, 500);
    this.persist();
    return log;
  }

  getAdminManagementOverview() {
    const admins = this.listAdmins();
    const byRole = { super_admin: 0, finance: 0, moderator: 0, viewer: 0 } as Record<AdminUser["role"], number>;
    for (const a of admins) byRole[a.role] += 1;
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentActivity = this.getAuditLogs(8, 0, {});
    return {
      total: admins.length,
      active: admins.filter((a) => a.active).length,
      inactive: admins.filter((a) => !a.active).length,
      byRole,
      loggedInRecently: admins.filter((a) => a.lastLoginAt && a.lastLoginAt > weekAgo).length,
      recentActivity,
      admins,
    };
  }

  private filterAuditLogs(filters: { action?: string; adminId?: string; adminEmail?: string }) {
    let logs = this.store.auditLogs;
    if (filters.action) logs = logs.filter((l) => l.action.includes(filters.action!));
    if (filters.adminId) logs = logs.filter((l) => l.adminId === filters.adminId);
    if (filters.adminEmail) {
      const email = filters.adminEmail.toLowerCase();
      logs = logs.filter((l) => l.adminEmail.toLowerCase().includes(email));
    }
    return logs;
  }

  getAuditLogs(
    limit = 100,
    offset = 0,
    filters: { action?: string; adminId?: string; adminEmail?: string } = {}
  ): AuditLogEntry[] {
    return this.filterAuditLogs(filters).slice(offset, offset + limit);
  }

  countAuditLogs(filters: { action?: string; adminId?: string; adminEmail?: string } = {}): number {
    return this.filterAuditLogs(filters).length;
  }

  addSecurityEvent(event: Omit<SecurityEvent, "id">): SecurityEvent {
    // One fraud alert per unique incident — retries/SMS requeues must not flood the feed.
    if (event.type === "fraud_alert") {
      const fingerprint = fraudAlertFingerprint(event.message, event.playerId);
      const existing = this.store.securityEvents.find(
        (e) => e.type === "fraud_alert" && fraudAlertFingerprint(e.message, e.playerId) === fingerprint
      );
      if (existing) return existing;
    }

    const entry: SecurityEvent = { ...event, id: newId("sec") };
    this.store.securityEvents.unshift(entry);
    this.store.securityEvents = this.store.securityEvents.slice(0, 300);
    this.persist();
    this.securityEventHook?.(entry);
    return entry;
  }

  getSecurityEvents(limit = 100): SecurityEvent[] {
    return this.store.securityEvents.slice(0, limit);
  }

  suspendUser(playerId: string, reason: string, adminId: string): SuspendedUser {
    const existing = this.store.suspendedUsers.find((s) => s.playerId === playerId);
    if (existing) throw new Error("User already suspended.");
    const entry: SuspendedUser = {
      playerId,
      reason,
      suspendedBy: adminId,
      suspendedAt: Date.now(),
    };
    this.store.suspendedUsers.push(entry);
    this.addSecurityEvent({
      type: "suspension",
      severity: "high",
      message: `User ${playerId} suspended: ${reason}`,
      playerId,
      adminId,
      createdAt: Date.now(),
    });
    this.persist();
    return entry;
  }

  reactivateUser(playerId: string): void {
    this.store.suspendedUsers = this.store.suspendedUsers.filter((s) => s.playerId !== playerId);
    this.persist();
  }

  isSuspended(playerId: string): boolean {
    return this.store.suspendedUsers.some((s) => s.playerId === playerId);
  }

  getSuspension(playerId: string): SuspendedUser | undefined {
    return this.store.suspendedUsers.find((s) => s.playerId === playerId);
  }

  listSuspended(): SuspendedUser[] {
    return [...this.store.suspendedUsers];
  }
}

export { hashPassword };
