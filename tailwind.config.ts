import type { Config } from "tailwindcss";

/** Colours come from CSS variables in src/app/globals.css (RGB channels, so /opacity works). */
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  // dark: applies when the theme is dark, or "system" on a computer set to dark (the same two cases globals.css colours).
  // Light only (owner, 8 Dec 2026). Nothing sets data-theme="dark" any more, so the dark: classes left in components never apply.
  darkMode: ["variant", '&:is([data-theme="dark"] *)'],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: token("background"),
        surface: { DEFAULT: token("surface"), 2: token("surface-2") },
        foreground: token("foreground"),
        muted: { foreground: token("muted-foreground") },
        border: token("border"),
        input: token("input"),
        ring: token("ring"),
        // Sales accent, from the test page the owner chose (8 Dec 2026): navy with white in light, gold with navy in dark.
        brand: { DEFAULT: token("brand"), foreground: token("brand-foreground"), ink: token("brand-ink") },
        gold: { DEFAULT: token("gold"), ink: token("gold-ink") },
        primary: { DEFAULT: token("primary"), foreground: token("primary-foreground") },
        accent: { DEFAULT: token("accent"), foreground: token("accent-foreground") },
        success: { DEFAULT: token("success"), soft: token("success-soft") },
        warning: { DEFAULT: token("warning"), soft: token("warning-soft") },
        danger: { DEFAULT: token("danger"), soft: token("danger-soft") },
        info: { DEFAULT: token("info"), soft: token("info-soft") },
        peach: { DEFAULT: token("peach"), foreground: token("peach-foreground") },
        sky: { DEFAULT: token("sky"), foreground: token("sky-foreground") },
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        DEFAULT: "var(--radius)",
        md: "var(--radius)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
      },
      boxShadow: {
        1: "var(--shadow-1)",
        2: "var(--shadow-2)",
        3: "var(--shadow-3)",
      },
      // Type scale (px / line height): caption 12/16, footnote 13/18, callout 14/20, body 15/22,
      // headline 17/24 semibold, title 20/26, title-lg 24/30, display 30/36.
      fontSize: {
        caption: ["12px", "16px"],
        footnote: ["13px", "18px"],
        callout: ["14px", "20px"],
        body: ["15px", "22px"],
        headline: ["17px", { lineHeight: "24px", fontWeight: "600" }],
        title: ["20px", { lineHeight: "26px", fontWeight: "600" }],
        "title-lg": ["24px", { lineHeight: "30px", fontWeight: "650" }],
        display: ["30px", { lineHeight: "36px", fontWeight: "700" }],
      },
      spacing: { tap: "var(--tap)" },
      minHeight: { tap: "var(--tap)" },
      minWidth: { tap: "var(--tap)" },
      transitionTimingFunction: { out: "var(--ease-out)", "in-out": "var(--ease-in-out)" },
      transitionDuration: { fast: "120ms", DEFAULT: "180ms", slow: "240ms" },
      zIndex: { sticky: "20", nav: "30", overlay: "40", modal: "50", popover: "60", toast: "70" },
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "rise-in": { from: { opacity: "0", transform: "translateY(6px)" }, to: { opacity: "1", transform: "none" } },
        "sheet-in": { from: { transform: "translateX(100%)" }, to: { transform: "none" } },
        "sheet-up": { from: { transform: "translateY(100%)" }, to: { transform: "none" } },
        "sheet-out": { from: { transform: "none" }, to: { transform: "translateX(100%)" } },
        "sheet-down": { from: { transform: "none" }, to: { transform: "translateY(100%)" } },
        "fade-out": { from: { opacity: "1" }, to: { opacity: "0" } },
        "pop-in": { from: { opacity: "0", transform: "scale(0.96)" }, to: { opacity: "1", transform: "none" } },
        "pop-out": { from: { opacity: "1", transform: "none" }, to: { opacity: "0", transform: "scale(0.96)" } },
        shimmer: { "0%": { opacity: "0.55" }, "50%": { opacity: "1" }, "100%": { opacity: "0.55" } },
      },
      animation: {
        "fade-in": "fade-in 180ms var(--ease-out)",
        "rise-in": "rise-in 200ms var(--ease-out)",
        // Sheets and dialogs arrive and leave along the same path, on Apple's sheet curve.
        "sheet-in": "sheet-in 420ms var(--ease-sheet)",
        "sheet-up": "sheet-up 420ms var(--ease-sheet)",
        "sheet-out": "sheet-out 280ms var(--ease-sheet)",
        "sheet-down": "sheet-down 280ms var(--ease-sheet)",
        "fade-out": "fade-out 200ms var(--ease-out)",
        "pop-in": "pop-in 300ms var(--ease-sheet)",
        "pop-out": "pop-out 180ms var(--ease-out)",
        shimmer: "shimmer 1.4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
