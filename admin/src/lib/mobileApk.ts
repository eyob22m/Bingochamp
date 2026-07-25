import { APP_VERSION_CODE, APP_VERSION_NAME } from "./appVersion";
import { getApiBase, isNativeApp } from "./apiBase";
import { getToken } from "./auth";

export interface RemoteApkInfo {
  ready: boolean;
  size: number;
  versionCode: number;
  versionName: string;
  builtAt: string | null;
  downloadPath: string;
}

/** Public gateway APK URL (merchant SMS app). */
export function gatewayApkPublicUrl(): string {
  if (isNativeApp()) {
    const api = getApiBase();
    if (api) return `${api.replace(/\/$/, "")}/admin/bingo-champ-gateway.apk?v=${APP_VERSION_CODE}`;
  }
  const base = import.meta.env.BASE_URL || "/admin/";
  const path = `${base.endsWith("/") ? base : `${base}/`}bingo-champ-gateway.apk`;
  if (typeof window !== "undefined") {
    return new URL(`${path}?v=${APP_VERSION_CODE}`, window.location.origin).href;
  }
  return `${path}?v=${APP_VERSION_CODE}`;
}

/** Public APK URL — on server web admin or for native app downloading from backend. */
export function apkPublicUrl(): string {
  if (isNativeApp()) {
    const api = getApiBase();
    if (api) return `${api.replace(/\/$/, "")}/admin/bingo-champ-admin.apk`;
  }
  const base = import.meta.env.BASE_URL || "/admin/";
  const path = `${base.endsWith("/") ? base : `${base}/`}bingo-champ-admin.apk`;
  if (typeof window !== "undefined") {
    return new URL(path, window.location.origin).href;
  }
  return path;
}

export function getLocalAppVersion(): { versionCode: number; versionName: string } {
  return { versionCode: APP_VERSION_CODE, versionName: APP_VERSION_NAME };
}

function triggerDownload(blob: Blob, filename = "BingoChamp-Admin.apk") {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function checkStaticApkAvailable(): Promise<boolean> {
  try {
    const res = await fetch(apkPublicUrl(), { method: "HEAD" });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchRemoteApkInfo(): Promise<RemoteApkInfo | null> {
  const token = getToken();
  if (token) {
    try {
      const res = await fetch(`${getApiBase()}/api/admin/mobile/apk/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        return (await res.json()) as RemoteApkInfo;
      }
    } catch {
      /* fall through */
    }
  }

  // Unauthenticated fallback: static APK + version.json on web
  try {
    const versionUrl = apkPublicUrl().replace(/\.apk$/i, ".version.json");
    const [apkHead, versionRes] = await Promise.all([
      fetch(apkPublicUrl(), { method: "HEAD" }),
      fetch(versionUrl),
    ]);
    if (!apkHead.ok) return null;
    let versionCode = 0;
    let versionName = "unknown";
    let builtAt: string | null = null;
    if (versionRes.ok) {
      const data = (await versionRes.json()) as {
        versionCode?: number;
        versionName?: string;
        builtAt?: string;
      };
      versionCode = Number(data.versionCode) || 0;
      versionName = String(data.versionName || "unknown");
      builtAt = data.builtAt ? String(data.builtAt) : null;
    }
    return {
      ready: true,
      size: Number(apkHead.headers.get("content-length") || 0),
      versionCode,
      versionName,
      builtAt,
      downloadPath: "/admin/bingo-champ-admin.apk",
    };
  } catch {
    return null;
  }
}

export async function checkAdminApkAvailable(): Promise<boolean> {
  const info = await fetchRemoteApkInfo();
  if (info?.ready) return true;
  return checkStaticApkAvailable();
}

export function isUpdateAvailable(remote: RemoteApkInfo | null): boolean {
  if (!remote?.ready) return false;
  if (!remote.versionCode) return true;
  return remote.versionCode > APP_VERSION_CODE;
}

/** Open/download the latest APK so Android can install it. */
export async function openAppUpdate(): Promise<{ updateAvailable: boolean; remote: RemoteApkInfo | null }> {
  const remote = await fetchRemoteApkInfo();
  if (!remote?.ready) {
    throw new Error("Update package is not available on the server yet.");
  }

  const url = apkPublicUrl();

  if (isNativeApp()) {
    // Open in system browser / download manager so the user can install.
    const opened = window.open(url, "_system");
    if (!opened) {
      // Fallback: navigate current webview (Android often starts download)
      window.location.href = url;
    }
  } else {
    const token = getToken();
    if (token) {
      try {
        const res = await fetch(`${getApiBase()}/api/admin/mobile/apk`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          triggerDownload(await res.blob());
          return { updateAvailable: isUpdateAvailable(remote), remote };
        }
      } catch {
        /* fall through */
      }
    }
    const staticRes = await fetch(url);
    if (!staticRes.ok) throw new Error("Mobile APK is not available yet.");
    triggerDownload(await staticRes.blob());
  }

  return { updateAvailable: isUpdateAvailable(remote), remote };
}

export async function downloadAdminApk(): Promise<void> {
  await openAppUpdate();
}
