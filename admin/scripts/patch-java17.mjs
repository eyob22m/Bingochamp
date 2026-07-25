import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const adminRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const targets = [
  join(adminRoot, "android/app/capacitor.build.gradle"),
  join(adminRoot, "node_modules/@capacitor/android/capacitor/build.gradle"),
];

for (const file of targets) {
  if (!existsSync(file)) continue;
  const text = readFileSync(file, "utf8");
  const patched = text.replaceAll("JavaVersion.VERSION_21", "JavaVersion.VERSION_17");
  if (patched !== text) {
    writeFileSync(file, patched);
    console.log("patched", file);
  }
}
