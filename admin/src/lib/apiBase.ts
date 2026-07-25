import { Capacitor } from "@capacitor/core";



const STORAGE_KEY = "bingo_admin_api_base";



/** Fix common mobile keyboard / paste issues (backslashes, missing slashes). */

export function normalizeBase(url: string): string {

  let s = url.trim();

  if (!s) return "";



  s = s.replace(/\\/g, "/");

  s = s.replace(/^(https?):[/\\]+/i, (_, proto: string) => `${proto.toLowerCase()}://`);



  if (!/^https?:\/\//i.test(s)) {

    s = `http://${s.replace(/^\/+/, "")}`;

  }



  // User pasted a full API path instead of the server root.

  s = s.replace(/\/api\/admin(?:\/.*)?$/i, "");

  s = s.replace(/\/+$/, "");



  return s;

}



/** Normalize and validate a backend base URL; throws on invalid input. */

export function parseApiBase(url: string): string {

  const normalized = normalizeBase(url);

  if (!normalized) {

    throw new Error("Enter a backend server URL first.");

  }



  let parsed: URL;

  try {

    parsed = new URL(normalized);

  } catch {

    throw new Error("Invalid URL format. Use e.g. http://192.168.1.4:3001");

  }



  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {

    throw new Error("URL must start with http:// or https://");

  }

  if (!parsed.hostname) {

    throw new Error("Invalid URL — missing host name.");

  }



  const path =

    parsed.pathname && parsed.pathname !== "/"

      ? parsed.pathname.replace(/\/+$/, "")

      : "";



  return `${parsed.protocol}//${parsed.host}${path}`;

}



/** Default backend URL from build-time env (empty if not configured). */

export function getBuiltInApiBase(): string {

  const env = import.meta.env.VITE_API_URL as string | undefined;

  if (env?.trim()) return normalizeBase(env);

  return "";

}



export function isLocalhostUrl(url: string): boolean {

  return /localhost|127\.0\.0\.1/i.test(url);

}

export function isPrivateLanUrl(url: string): boolean {

  try {

    const host = new URL(parseApiBase(url)).hostname;

    if (isLocalhostUrl(host)) return true;

    return /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

  } catch {

    return false;

  }

}



/** API origin for admin requests (empty = same origin / Vite dev proxy). */

export function getApiBase(): string {

  const stored = localStorage.getItem(STORAGE_KEY);

  if (stored?.trim() && !shouldIgnoreStoredApiBase(stored)) {

    try {

      return parseApiBase(stored);

    } catch {

      return normalizeBase(stored);

    }

  }

  const builtIn = getBuiltInApiBase();

  if (builtIn && !shouldIgnoreStoredApiBase(builtIn)) return builtIn;

  // Web deploy behind nginx — API is proxied on the same host (/api, /health).

  if (!isNativeApp() && typeof window !== "undefined") {

    return window.location.origin;

  }

  return builtIn;

}



/** Ignore stale dev/LAN URLs when a different server should be used. */

function shouldIgnoreStoredApiBase(url: string): boolean {

  if (typeof window === "undefined") return false;

  try {

    const storedHost = new URL(parseApiBase(url)).hostname;

    if (isNativeApp()) {

      const builtIn = getBuiltInApiBase();

      if (!builtIn) return isPrivateLanUrl(url) && isLocalhostUrl(url);

      const builtInHost = new URL(parseApiBase(builtIn)).hostname;

      if (storedHost === builtInHost) return false;

      return isPrivateLanUrl(url);

    }

    const currentHost = window.location.hostname;

    if (storedHost === currentHost) return false;

    if (isLocalhostUrl(url)) return true;

    return isPrivateLanUrl(url);

  } catch {

    return false;

  }

}



export function setApiBase(url: string): void {

  const trimmed = url.trim();

  if (!trimmed) {

    localStorage.removeItem(STORAGE_KEY);

    return;

  }

  localStorage.setItem(STORAGE_KEY, parseApiBase(trimmed));

}



export function isNativeApp(): boolean {

  return Capacitor.isNativePlatform();

}



/** Verify the backend is reachable before login. */

export async function testApiConnection(baseUrl: string): Promise<void> {

  const base = parseApiBase(baseUrl);

  if (isNativeApp() && isLocalhostUrl(base)) {

    throw new Error(

      "localhost does not work on a phone. Use your PC's LAN IP instead, e.g. http://192.168.1.4:3001"

    );

  }



  let res: Response;

  try {

    res = await fetch(`${base}/health`, { method: "GET" });

  } catch {

    const hint = isNativeApp()

      ? isPrivateLanUrl(base)

        ? `Cannot reach ${base}. Ensure the backend is running on your PC and your phone is on the same Wi‑Fi.`

        : `Cannot reach ${base}. Check your internet connection and that the server is online.`

      : `Cannot reach ${base}. Make sure the server is running.`;

    throw new Error(hint);

  }



  const contentType = res.headers.get("content-type") ?? "";

  const body = await res.text();



  if (!res.ok) {

    throw new Error(`Server at ${base} responded with HTTP ${res.status}.`);

  }



  let data: unknown;

  try {

    data = JSON.parse(body);

  } catch {

    if (contentType.includes("text/html") || body.trimStart().startsWith("<!")) {

      throw new Error(

        `Server at ${base} returned a web page, not the API. Use the backend URL on port 3001 (e.g. http://192.168.1.4:3001), not the admin dashboard.`

      );

    }

    throw new Error(`Server at ${base} did not return JSON. Check the URL format (use http:// with two slashes).`);

  }



  if (

    typeof data !== "object" ||

    data === null ||

    !("status" in data) ||

    (data as { service?: string }).service !== "bingo-champ-backend"

  ) {

    throw new Error(

      `Server at ${base} is reachable but is not the Bingo Champ backend. Check the URL and port.`

    );

  }

}


