import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        midnight: {
          DEFAULT: "#0B1220",
          950: "#060B14",
          900: "#0B1220",
          800: "#111B2E",
          700: "#18243C",
          600: "#223252",
        },
        ivory: {
          DEFAULT: "#F6F1E6",
          50: "#FCFAF4",
          100: "#F6F1E6",
          200: "#ECE3D1",
          300: "#DED1B8",
        },
        gold: {
          DEFAULT: "#C6A15B",
          300: "#E4CD9B",
          400: "#D3B273",
          500: "#C6A15B",
          600: "#A5813C",
          700: "#7F6229",
        },
        ink: {
          DEFAULT: "#101827",
          muted: "#5B6472",
          soft: "#8A8F99",
        },
        line: "#E4DAC7",
        positive: "#2E6B4F",
        caution: "#B07A2A",
        critical: "#A03A32",
        info: "#2F5D8C",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(16,24,39,0.04), 0 12px 28px -18px rgba(16,24,39,0.25)",
        lift: "0 2px 4px rgba(16,24,39,0.05), 0 24px 48px -24px rgba(11,18,32,0.35)",
      },
      letterSpacing: {
        label: "0.14em",
      },
      maxWidth: {
        content: "78rem",
      },
    },
  },
  plugins: [],
};

export default config;
