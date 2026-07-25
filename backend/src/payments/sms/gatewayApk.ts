import { existsSync, statSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

/** Keep in sync with sms-gateway-app/app/build.gradle versionCode / versionName */
export const GATEWAY_APK_VERSION_CODE = 55;
export const GATEWAY_APK_VERSION_NAME = "1.14.9";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

function apkCandidates(): string[] {
  const fromEnv = process.env.GATEWAY_APK_PATH?.trim();
  const paths = [
    fromEnv,
    "/app/apk/bingo-champ-gateway.apk",
    join(REPO_ROOT, "admin/public/bingo-champ-gateway.apk"),
    join(REPO_ROOT, "sms-gateway-app/app/build/outputs/apk/debug/app-debug.apk"),
    join(REPO_ROOT, "sms-gateway-app/app/build/outputs/apk/release/app-release.apk"),
  ];
  return paths.filter((p): p is string => Boolean(p));
}

export function resolveGatewayApkPath(): string | null {
  for (const path of apkCandidates()) {
    if (existsSync(path)) return path;
  }
  return null;
}

export function getGatewayApkMeta(): {
  ready: boolean;
  size: number;
  path: string | null;
  versionCode: number;
  versionName: string;
} {
  const path = resolveGatewayApkPath();
  if (!path) {
    return {
      ready: false,
      size: 0,
      path: null,
      versionCode: GATEWAY_APK_VERSION_CODE,
      versionName: GATEWAY_APK_VERSION_NAME,
    };
  }
  return {
    ready: true,
    size: statSync(path).size,
    path,
    versionCode: GATEWAY_APK_VERSION_CODE,
    versionName: GATEWAY_APK_VERSION_NAME,
  };
}
