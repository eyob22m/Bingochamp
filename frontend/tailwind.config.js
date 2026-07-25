/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ["system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "sans-serif"],
      },
      colors: {
        heading: "var(--color-heading)",
        fg: "var(--color-fg)",
        muted: "var(--color-muted)",
        subtle: "var(--color-subtle)",
        border: {
          DEFAULT: "var(--color-border)",
          faint: "var(--color-border-faint)",
        },
        surface: {
          DEFAULT: "rgb(var(--color-surface-rgb))",
          muted: "rgb(var(--color-surface-muted-rgb) / <alpha-value>)",
          elevated: "rgb(var(--color-surface-elevated-rgb))",
        },
        primary: {
          DEFAULT: "rgb(var(--color-primary-rgb) / <alpha-value>)",
          muted: "rgb(var(--color-primary-rgb) / 0.12)",
        },
        secondary: {
          DEFAULT: "rgb(var(--color-secondary-rgb) / <alpha-value>)",
          muted: "rgb(var(--color-secondary-rgb) / 0.12)",
        },
        accent: {
          DEFAULT: "rgb(var(--color-accent-rgb) / <alpha-value>)",
          muted: "rgb(var(--color-accent-rgb) / 0.12)",
        },
        gold: {
          DEFAULT: "#f5b800",
          dim: "#d4a017",
        },
        app: {
          bg: "rgb(var(--color-surface-rgb))",
          card: "rgb(var(--color-surface-elevated-rgb))",
          surface: "rgb(var(--color-surface-muted-rgb))",
        },
        bingo: {
          bg: "var(--tg-bg)",
          card: "var(--tg-secondary-bg)",
          accent: "var(--tg-button)",
          called: "#22c55e",
          free: "#6366f1",
        },
        tg: {
          text: "var(--tg-text)",
          hint: "var(--tg-hint)",
        },
      },
      boxShadow: {
        card: "var(--shadow-card)",
        nav: "var(--shadow-nav)",
        "glow-sm": "var(--shadow-glow-sm)",
        "glow-accent-sm": "var(--shadow-glow-accent-sm)",
        gold: "0 4px 24px rgba(245, 184, 0, 0.35)",
      },
      minHeight: { app: "100dvh" },
      padding: { safe: "max(1rem, var(--safe-area-bottom))" },
    },
  },
  plugins: [],
};
