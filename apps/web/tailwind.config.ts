import type { Config } from "tailwindcss";

/**
 * توکن‌های طراحی «دانا — Premium Immersive EdTech»
 * رنگ‌ها به متغیرهای CSS وصل‌اند تا پوسته روشن/تاریک بدون کلاس تکراری کار کند.
 * جزئیات: docs/DESIGN_SYSTEM.md
 */
const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./features/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--bg) / <alpha-value>)",
        muted: "rgb(var(--bg-muted) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        "surface-2": "rgb(var(--surface-2) / <alpha-value>)",
        "surface-3": "rgb(var(--surface-3) / <alpha-value>)",
        border: "rgb(var(--border) / <alpha-value>)",
        "border-strong": "rgb(var(--border-strong) / <alpha-value>)",
        text: "rgb(var(--text) / <alpha-value>)",
        "text-muted": "rgb(var(--text-muted) / <alpha-value>)",
        primary: {
          DEFAULT: "rgb(var(--primary) / <alpha-value>)",
          hover: "rgb(var(--primary-hover) / <alpha-value>)",
          soft: "rgb(var(--primary-soft) / <alpha-value>)",
        },
        link: "rgb(var(--link) / <alpha-value>)",
        iris: {
          DEFAULT: "rgb(var(--iris) / <alpha-value>)",
          soft: "rgb(var(--iris-soft) / <alpha-value>)",
        },
        aqua: {
          DEFAULT: "rgb(var(--aqua) / <alpha-value>)",
          soft: "rgb(var(--aqua-soft) / <alpha-value>)",
        },
        gold: {
          DEFAULT: "rgb(var(--accent) / <alpha-value>)",
          soft: "rgb(var(--accent-soft) / <alpha-value>)",
        },
        success: "rgb(var(--success) / <alpha-value>)",
        warning: "rgb(var(--warning) / <alpha-value>)",
        danger: "rgb(var(--danger) / <alpha-value>)",
        streak: "rgb(var(--streak) / <alpha-value>)",
        accent: "rgb(var(--accent) / <alpha-value>)",
        overlay: "rgb(var(--overlay) / <alpha-value>)",
        "on-accent": "rgb(var(--on-accent) / <alpha-value>)",
      },
      fontFamily: {
        sans: [
          "Vazirmatn Variable",
          "Vazirmatn",
          "IRANSans",
          "Tahoma",
          "Noto Sans Arabic",
          "system-ui",
          "sans-serif",
        ],
        latin: ["Inter Variable", "Inter", "system-ui", "sans-serif"],
        mono: [
          "JetBrains Mono Variable",
          "JetBrains Mono",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
      borderRadius: {
        sm: "10px",
        md: "14px",
        lg: "20px",
        xl: "26px",
        "2xl": "32px",
      },
      boxShadow: {
        sm: "0 1px 2px rgb(2 6 23 / 0.06)",
        md: "0 10px 30px -12px rgb(2 6 23 / 0.22)",
        lg: "0 28px 70px -28px rgb(2 6 23 / 0.55)",
        glow: "0 12px 40px -10px rgb(var(--primary) / 0.55)",
        "glow-iris": "0 12px 40px -12px rgb(var(--iris) / 0.5)",
        "glow-aqua": "0 12px 40px -12px rgb(var(--aqua) / 0.45)",
        card: "0 1px 2px rgb(2 6 23 / 0.04), 0 18px 40px -24px rgb(2 6 23 / 0.3)",
        "card-dark": "inset 0 1px 0 rgb(255 255 255 / 0.04), 0 25px 60px -28px rgb(0 0 0 / 0.8)",
      },
      maxWidth: {
        prose: "720px",
        page: "1240px",
      },
      spacing: {
        18: "4.5rem",
        22: "5.5rem",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "none" },
        },
        "msg-in": {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "none" },
        },
        dots: {
          "0%,100%": { opacity: "0.25", transform: "translateY(0)" },
          "50%": { opacity: "1", transform: "translateY(-3px)" },
        },
        flame: {
          "0%,100%": { transform: "scale(1) rotate(-2deg)" },
          "50%": { transform: "scale(1.08) rotate(2deg)" },
        },
        shimmer: {
          "100%": { transform: "translateX(-100%)" },
        },
        pop: {
          "50%": { transform: "scale(1.03)" },
        },
        shake: {
          "20%,60%": { transform: "translateX(-4px)" },
          "40%,80%": { transform: "translateX(4px)" },
        },
        floaty: {
          "0%,100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-8px)" },
        },
        "pulse-soft": {
          "0%,100%": { opacity: "0.35" },
          "50%": { opacity: "0.6" },
        },
        caret: {
          "50%": { opacity: "0" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.4s cubic-bezier(0, 0, 0.2, 1) both",
        "msg-in": "msg-in 0.25s cubic-bezier(0, 0, 0.2, 1) both",
        dots: "dots 1.2s infinite",
        flame: "flame 2s ease-in-out infinite",
        shimmer: "shimmer 1.4s linear infinite",
        pop: "pop 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)",
        shake: "shake 0.3s",
        floaty: "floaty 6s ease-in-out infinite",
        "pulse-soft": "pulse-soft 8s ease-in-out infinite",
        caret: "caret 0.8s steps(1) infinite",
      },
      transitionTimingFunction: {
        premium: "cubic-bezier(0.2, 0, 0, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
