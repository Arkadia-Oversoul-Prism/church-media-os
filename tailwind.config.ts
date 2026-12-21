import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        forest: {
          DEFAULT: "#123027",
          950: "#06110D",
          900: "#0A1A14",
          800: "#10261D",
          700: "#173527",
          600: "#214A36",
        },
        charcoal: {
          DEFAULT: "#232622",
          900: "#1A1D19",
          800: "#2A2E29",
          700: "#3A3F38",
          600: "#4B5148",
        },
        ivory: {
          DEFAULT: "#F7F2E7",
          50: "#FCFAF3",
          100: "#F7F2E7",
          200: "#EDE5D4",
          300: "#DCD0B8",
        },
        brass: {
          DEFAULT: "#B08A4F",
          200: "#E7D9BC",
          300: "#DDC69A",
          400: "#C9AC74",
          500: "#B08A4F",
          600: "#8F6E3B",
          700: "#6E5429",
        },
        ink: {
          DEFAULT: "#17211C",
          muted: "#55605A",
          soft: "#838C86",
        },
        line: "#E0D6C2",
        positive: "#2F6B4E",
        caution: "#A97A2C",
        critical: "#9C3B33",
        info: "#365F7D",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
      },
      boxShadow: {
        card: "0 1px 1px rgba(23,33,28,0.03), 0 10px 24px -20px rgba(23,33,28,0.35)",
        lift: "0 2px 4px rgba(23,33,28,0.05), 0 28px 56px -28px rgba(6,17,13,0.45)",
      },
      letterSpacing: {
        label: "0.14em",
      },
      maxWidth: {
        content: "78rem",
      },
      transitionDuration: {
        DEFAULT: "160ms",
      },
    },
  },
  plugins: [],
};

export default config;
