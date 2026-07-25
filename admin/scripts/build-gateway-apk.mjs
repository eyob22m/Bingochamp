import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const gatewayDir = join(repoRoot, "sms-gateway-app");
const apkOut = join(gatewayDir, "app/build/outputs/apk/debug/app-debug.apk");
const publicDir = join(repoRoot, "admin/public");
const destApk = join(publicDir, "bingo-champ-gateway.apk");
const versionFile = join(publicDir, "bingo-champ-gateway.version.json");

const versionCode = process.env.GATEWAY_VERSION_CODE || "55";
const versionName = process.env.GATEWAY_VERSION_NAME || "1.14.9";

console.log(`Building gateway APK v${versionName} (${versionCode})...`);

const gradle = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
const build = spawnSync(gradle, ["assembleDebug"], {
  cwd: gatewayDir,
  stdio: "inherit",
  shell: true,
});

if (build.status !== 0) {
  console.error("Gateway APK build failed");
  process.exit(build.status ?? 1);
}

if (!existsSync(apkOut)) {
  console.error("APK not found at", apkOut);
  process.exit(1);
}

mkdirSync(publicDir, { recursive: true });
copyFileSync(apkOut, destApk);
writeFileSync(versionFile, JSON.stringify({ versionCode: Number(versionCode), versionName }, null, 2) + "\n");

console.log(`Copied to ${destApk}`);
