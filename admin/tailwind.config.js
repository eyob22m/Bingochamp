/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "system-ui", "sans-serif"],
        ethiopic: ['"Noto Sans Ethiopic"', '"Plus Jakarta Sans"', "system-ui", "sans-serif"],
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
        ring: "var(--color-ring)",
        surface: {
          DEFAULT: "rgb(var(--color-surface-rgb))",
          muted: "rgb(var(--color-surface-muted-rgb) / <alpha-value>)",
          elevated: "rgb(var(--color-surface-elevated-rgb))",
          overlay: "var(--color-surface-overlay)",
        },
        primary: {
          DEFAULT: "rgb(var(--color-primary-rgb) / <alpha-value>)",
          hover: "rgb(var(--color-primary-hover-rgb) / <alpha-value>)",
          muted: "rgb(var(--color-primary-rgb) / 0.12)",
          fg: "var(--color-primary-fg)",
        },
        secondary: {
          DEFAULT: "rgb(var(--color-secondary-rgb) / <alpha-value>)",
          hover: "rgb(var(--color-secondary-hover-rgb) / <alpha-value>)",
          muted: "rgb(var(--color-secondary-rgb) / 0.12)",
          fg: "var(--color-secondary-fg)",
        },
        accent: {
          DEFAULT: "rgb(var(--color-accent-rgb) / <alpha-value>)",
          hover: "rgb(var(--color-accent-hover-rgb) / <alpha-value>)",
          muted: "rgb(var(--color-accent-rgb) / 0.12)",
          fg: "var(--color-accent-fg)",
        },
        success: {
          DEFAULT: "rgb(var(--color-success-rgb) / <alpha-value>)",
        },
        warning: {
          DEFAULT: "rgb(var(--color-warning-rgb) / <alpha-value>)",
        },
        error: {
          DEFAULT: "rgb(var(--color-error-rgb) / <alpha-value>)",
        },
      },
      boxShadow: {
        soft: "var(--shadow-soft)",
        card: "var(--shadow-card)",
        elevated: "var(--shadow-elevated)",
        glow: "var(--shadow-glow)",
        "glow-accent": "var(--shadow-glow-accent)",
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1rem",
        "3xl": "1.25rem",
      },
      minHeight: {
        touch: "2.75rem",
      },
      minWidth: {
        touch: "2.75rem",
      },
      spacing: {
        touch: "2.75rem",
      },
      animation: {
        "fade-in": "fadeIn 0.4s cubic-bezier(0.22, 1, 0.36, 1)",
        "slide-up": "slideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1)",
        "slide-in-right": "slideInRight 0.35s cubic-bezier(0.22, 1, 0.36, 1)",
        shimmer: "shimmer 2s linear infinite",
      },
      keyframes: {
        fadeIn: {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        slideUp: {
          from: { opacity: "0", transform: "translateY(12px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        slideInRight: {
          from: { opacity: "0", transform: "translateX(12px)" },
          to: { opacity: "1", transform: "translateX(0)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "200% 0" },
          "100%": { backgroundPosition: "-200% 0" },
        },
      },
    },
  },
  plugins: [],
};
