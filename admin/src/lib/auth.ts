const TOKEN_KEY = "bingo-admin-token";
const ADMIN_KEY = "bingo-admin-user";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  active?: boolean;
}

function readStorage(key: string): string | null {
  return localStorage.getItem(key) ?? sessionStorage.getItem(key);
}

function writeStorage(key: string, value: string): void {
  localStorage.setItem(key, value);
  sessionStorage.removeItem(key);
}

function removeStorage(key: string): void {
  localStorage.removeItem(key);
  sessionStorage.removeItem(key);
}

/** Migrate legacy sessionStorage tokens into localStorage once. */
function migrateSessionStorage(): void {
  for (const key of [TOKEN_KEY, ADMIN_KEY]) {
    const legacy = sessionStorage.getItem(key);
    if (legacy && !localStorage.getItem(key)) {
      localStorage.setItem(key, legacy);
    }
    if (legacy) sessionStorage.removeItem(key);
  }
}

migrateSessionStorage();

export function getToken(): string | null {
  return readStorage(TOKEN_KEY);
}

export function setSession(token: string, admin: AdminUser) {
  writeStorage(TOKEN_KEY, token);
  writeStorage(ADMIN_KEY, JSON.stringify(admin));
  window.dispatchEvent(new Event("bingo-admin-auth-changed"));
}

export function getAdmin(): AdminUser | null {
  const raw = readStorage(ADMIN_KEY);
  return raw ? (JSON.parse(raw) as AdminUser) : null;
}

export function clearSession() {
  removeStorage(TOKEN_KEY);
  removeStorage(ADMIN_KEY);
  window.dispatchEvent(new Event("bingo-admin-auth-changed"));
}

export function isAuthenticated() {
  return Boolean(getToken());
}

/** Clear stale client session and send the admin back to login. */
export function handleUnauthorizedSession(): void {
  if (!getToken()) return;
  clearSession();
  if (typeof window === "undefined") return;
  const path = window.location.pathname + window.location.search;
  if (path.startsWith("/login")) return;
  window.location.assign("/login");
}
