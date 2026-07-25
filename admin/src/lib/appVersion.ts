/** Embedded at APK/web build time via VITE_APP_VERSION_* env vars. */
export const APP_VERSION_NAME = String(import.meta.env.VITE_APP_VERSION_NAME || "1.3.3");
export const APP_VERSION_CODE = Number(import.meta.env.VITE_APP_VERSION_CODE || "7") || 7;
