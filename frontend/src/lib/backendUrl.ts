/** Backend base URL — Vite dev proxies /api and /socket.io to :3001. */
export function getBackendUrl(): string {
  const fromEnv = import.meta.env.VITE_API_URL || import.meta.env.VITE_SOCKET_URL;
  if (fromEnv) return String(fromEnv).replace(/\/$/, "");

  // Dev server proxies API + socket.io to the backend
  if (import.meta.env.DEV) {
    return window.location.origin;
  }

  const { hostname, protocol } = window.location;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return "http://localhost:3001";
  }

  return `${protocol}//${window.location.host}`;
}
