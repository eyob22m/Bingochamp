import { spawnSync } from "child_process";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const adminDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const serverUrl = (process.env.VITE_API_URL || "https://bingochampgame.lat").replace(/\/$/, "");

const env = {
  ...process.env,
  VITE_API_URL: serverUrl,
  VITE_BASE_PATH: "/",
  VITE_APP_VERSION_CODE: process.env.VITE_APP_VERSION_CODE || "7",
  VITE_APP_VERSION_NAME: process.env.VITE_APP_VERSION_NAME || "1.3.3",
  APP_VERSION_CODE: process.env.VITE_APP_VERSION_CODE || "7",
  APP_VERSION_NAME: process.env.VITE_APP_VERSION_NAME || "1.3.3",
};

console.log(`Building admin APK for ${serverUrl} v${env.VITE_APP_VERSION_NAME} (${env.VITE_APP_VERSION_CODE})`);

const result = spawnSync("npm", ["run", "apk:debug"], {
  cwd: adminDir,
  env,
  stdio: "inherit",
  shell: true,
});

process.exit(result.status ?? 1);
