export function mapMethodToProvider(method: string): "telebirr" | "cbe" | null {
  const m = method.toLowerCase();
  if (m.includes("tele")) return "telebirr";
  if (m.includes("cbe")) return "cbe";
  return null;
}
