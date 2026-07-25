import { useMemo } from "react";
import { useTheme } from "./theme";

function readVar(name: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function rgbVar(name: string, fallback: string) {
  return `rgb(${readVar(name, fallback)})`;
}

export function useChartTheme() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  return useMemo(
    () => ({
      grid: readVar("--chart-grid", isDark ? "#334155" : "#e2e8f0"),
      tooltipBg: readVar("--chart-tooltip-bg", isDark ? "#1e293b" : "#ffffff"),
      tooltipBorder: readVar(
        "--chart-tooltip-border",
        isDark ? "rgba(148,163,184,0.18)" : "rgba(15,23,42,0.08)"
      ),
      tick: readVar("--color-muted", isDark ? "#94a3b8" : "#64748b"),
      tooltipFg: readVar("--chart-tooltip-fg", isDark ? "#e2e8f0" : "#334155"),
      primary: rgbVar("--color-primary-rgb", isDark ? "52 211 153" : "16 185 129"),
      secondary: rgbVar("--color-secondary-rgb", isDark ? "96 165 250" : "59 130 246"),
      accent: rgbVar("--color-accent-rgb", isDark ? "251 191 36" : "245 158 11"),
      success: rgbVar("--color-success-rgb", isDark ? "74 222 128" : "34 197 94"),
      warning: rgbVar("--color-warning-rgb", isDark ? "251 191 36" : "245 158 11"),
      error: rgbVar("--color-error-rgb", isDark ? "248 113 113" : "239 68 68"),
    }),
    [isDark]
  );
}
