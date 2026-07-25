import { getBackendUrl } from "./backendUrl";

export function getSocketUrl(): string {
  return getBackendUrl();
}
