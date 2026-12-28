import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Keep workspace and packet typography in the repo so builds never depend on
// Google Fonts responses. Sources and licenses are recorded in ./fonts/.
const serif = localFont({
  variable: "--font-serif",
  src: [
    { path: "./fonts/fraunces-normal-100-900-opsz-latin.woff2", weight: "100 900", style: "normal" },
    { path: "./fonts/fraunces-italic-100-900-opsz-latin.woff2", weight: "100 900", style: "italic" },
  ],
  display: "swap",
  fallback: ["Georgia", "serif"],
  adjustFontFallback: "Times New Roman",
});

const geist = localFont({
  variable: "--font-geist",
  src: "./fonts/geist-normal-100-900-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  fallback: ["Arial", "sans-serif"],
});

// Paper only: printed packets keep Inter and IBM Plex Mono (app/styles/paper.css).
const sans = localFont({
  variable: "--font-sans-fallback",
  src: "./fonts/inter-normal-100-900-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  fallback: ["Arial", "sans-serif"],
});

const mono = localFont({
  variable: "--font-monospace",
  src: [
    { path: "./fonts/ibm-plex-mono-normal-400-latin.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-mono-normal-500-latin.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-mono-normal-600-latin.woff2", weight: "600", style: "normal" },
  ],
  display: "swap",
  fallback: ["monospace"],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: {
    default: "angryshallot — Built for the back of house",
    template: "%s · angryshallot",
  },
  applicationName: "angryshallot",
  description: "Recipes, invoice pricing, menu planning, and culinary operations across every venue. Built for the back of house.",
};

// viewport-fit=cover lets the mobile nav drawer pad itself with
// env(safe-area-inset-*) on notched phones.
export const viewport: Viewport = {
  themeColor: "#45213A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geist.variable} ${serif.variable} ${sans.variable} ${mono.variable} h-full antialiased`}
    >
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
