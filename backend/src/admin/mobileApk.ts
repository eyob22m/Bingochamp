import { existsSync, readFileSync, statSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

export interface AdminApkMeta {
  ready: boolean;
  size: number;
  path: string | null;
  versionCode: number;
  versionName: string;
  builtAt: string | null;
  downloadPath: string;
}

function apkCandidates(): string[] {
  const fromEnv = process.env.ADMIN_APK_PATH?.trim();
  const paths = [
    fromEnv,
    "/app/apk/bingo-champ-admin.apk",
    join(REPO_ROOT, "admin/public/bingo-champ-admin.apk"),
    join(REPO_ROOT, "admin/android/app/build/outputs/apk/debug/app-debug.apk"),
  ];
  return paths.filter((p): p is string => Boolean(p));
}

function versionCandidates(apkPath: string | null): string[] {
  const paths = [
    apkPath ? join(dirname(apkPath), "bingo-champ-admin.version.json") : null,
    "/app/apk/bingo-champ-admin.version.json",
    join(REPO_ROOT, "admin/public/bingo-champ-admin.version.json"),
  ];
  return paths.filter((p): p is string => Boolean(p));
}

export function resolveAdminApkPath(): string | null {
  for (const path of apkCandidates()) {
    if (existsSync(path)) return path;
  }
  return null;
}

function readVersionMeta(apkPath: string | null): {
  versionCode: number;
  versionName: string;
  builtAt: string | null;
} {
  for (const path of versionCandidates(apkPath)) {
    if (!existsSync(path)) continue;
    try {
      const raw = JSON.parse(readFileSync(path, "utf8")) as {
        versionCode?: number;
        versionName?: string;
        builtAt?: string;
      };
      return {
        versionCode: Number(raw.versionCode) || 0,
        versionName: String(raw.versionName || "0"),
        builtAt: raw.builtAt ? String(raw.builtAt) : null,
      };
    } catch {
      /* try next */
    }
  }
  if (apkPath && existsSync(apkPath)) {
    const mtime = statSync(apkPath).mtimeMs;
    return {
      versionCode: Math.floor(mtime / 1000),
      versionName: "unknown",
      builtAt: new Date(mtime).toISOString(),
    };
  }
  return { versionCode: 0, versionName: "0", builtAt: null };
}

export function getAdminApkMeta(): AdminApkMeta {
  const path = resolveAdminApkPath();
  const version = readVersionMeta(path);
  if (!path) {
    return {
      ready: false,
      size: 0,
      path: null,
      ...version,
      downloadPath: "/admin/bingo-champ-admin.apk",
    };
  }
  return {
    ready: true,
    size: statSync(path).size,
    path,
    ...version,
    downloadPath: "/admin/bingo-champ-admin.apk",
  };
}
