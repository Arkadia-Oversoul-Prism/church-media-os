import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Self-hosted so the production build never fetches fonts.googleapis.com: a
// build-time third-party fetch made `next build` fail whenever the runner could
// not reach Google, and the failure is not attributable to any source change.
const sans = localFont({
  src: "./fonts/inter-latin-variable.woff2",
  variable: "--font-sans",
  display: "swap",
  weight: "100 900",
});

const display = localFont({
  src: "./fonts/newsreader-latin-variable.woff2",
  variable: "--font-display",
  display: "swap",
  weight: "200 800",
});

export const metadata: Metadata = {
  title: {
    default: "Church Media OS",
    template: "%s · Church Media OS",
  },
  description:
    "The operating system for a church media department: services, production, equipment custody, volunteers, media approvals and the institutional archive.",
};

export const viewport: Viewport = {
  themeColor: "#123027",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
