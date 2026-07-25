export interface ErrorLogEntry {
  at: number;
  type: "uncaughtException" | "unhandledRejection" | "logged";
  message: string;
}

const MAX = 100;
const buffer: ErrorLogEntry[] = [];

export function logProcessError(type: ErrorLogEntry["type"], err: unknown): void {
  const message =
    err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? "unknown");
  buffer.unshift({ at: Date.now(), type, message: message.slice(0, 500) });
  if (buffer.length > MAX) buffer.length = MAX;
}

export function installErrorLogHandlers(): void {
  process.on("uncaughtException", (err) => {
    logProcessError("uncaughtException", err);
  });
  process.on("unhandledRejection", (reason) => {
    logProcessError("unhandledRejection", reason);
  });
}
