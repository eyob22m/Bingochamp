import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const adminDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(adminDir, "android/app/build/outputs/apk/debug/app-debug.apk");
const publicDir = join(adminDir, "public");
const dest = join(publicDir, "bingo-champ-admin.apk");
const versionPath = join(publicDir, "bingo-champ-admin.version.json");

const versionCode = Number(process.env.VITE_APP_VERSION_CODE || process.env.APP_VERSION_CODE || "5") || 5;
const versionName = String(process.env.VITE_APP_VERSION_NAME || process.env.APP_VERSION_NAME || "1.3.1");

if (!existsSync(src)) {
  console.error("APK not found. Build first: npm run cap:sync && cd android && gradlew.bat assembleDebug");
  process.exit(1);
}

mkdirSync(publicDir, { recursive: true });
copyFileSync(src, dest);

const meta = {
  versionCode,
  versionName,
  builtAt: new Date().toISOString(),
  fileName: "bingo-champ-admin.apk",
};
writeFileSync(versionPath, JSON.stringify(meta, null, 2) + "\n", "utf8");

console.log(`Copied APK to ${dest}`);
console.log(`Wrote version ${versionName} (${versionCode}) to ${versionPath}`);
