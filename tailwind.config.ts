import type { Config } from "tailwindcss";

/** Status colours used across the screens. Their values sit in globals.css, so dark mode changes them in one place. */
const tone = (name: string, shades: number[]) =>
  Object.fromEntries(shades.map((n) => [n, `hsl(var(--${name}-${n}) / <alpha-value>)`]));

const config: Config = {
  darkMode: "class", // Each user's own choice (components/theme). Print and public pages never get the class.
  content: [
    "./src/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "1rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      colors: {
        amber: tone("amber", [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]),
        red: tone("red", [50, 200, 500, 700]),
        green: tone("green", [50, 100, 200, 500, 700, 800, 900]),
        blue: tone("blue", [200]),
        // Brand system — driven by CSS variables (see globals.css)
        brand: {
          DEFAULT: "hsl(var(--brand))",
          foreground: "hsl(var(--brand-foreground))",
          50: "hsl(var(--brand-50))",
          100: "hsl(var(--brand-100))",
          600: "hsl(var(--brand-600))",
          700: "hsl(var(--brand-700))",
        },
        danger: {
          DEFAULT: "hsl(var(--danger))",
          foreground: "hsl(var(--danger-foreground))",
          50: "hsl(var(--danger-50))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
          50: "hsl(var(--info-50))",
        },
        // Semantic tokens
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        surface: "hsl(var(--surface))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
      },
      // Solid fills carry white text, so in dark mode they stay deeper than the same colour used for text.
      backgroundColor: {
        brand: { 600: "hsl(var(--brand-fill-600))", 700: "hsl(var(--brand-fill-700))" },
        info: { DEFAULT: "hsl(var(--info-fill))" },
        destructive: { DEFAULT: "hsl(var(--destructive-fill))" },
      },
      textColor: {
        primary: { DEFAULT: "hsl(var(--brand-700))" },
        secondary: { DEFAULT: "hsl(var(--info))" },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      boxShadow: {
        soft: "0 1px 2px 0 rgb(14 27 20 / 0.06)",
        card: "0 1px 2px 0 rgb(14 27 20 / 0.05), 0 2px 8px -2px rgb(14 27 20 / 0.06)",
        lift: "0 4px 10px -4px rgb(14 27 20 / 0.12), 0 16px 40px -10px rgb(14 27 20 / 0.22)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "sheet-up": {
          from: { transform: "translateY(100%)" },
          to: { transform: "translateY(0)" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        "fade-in": "fade-in 0.2s ease-out",
        "sheet-up": "sheet-up 0.26s cubic-bezier(0.32, 0.72, 0, 1)",
        shimmer: "shimmer 1.5s infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
