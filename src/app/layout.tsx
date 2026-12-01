import type { Metadata, Viewport } from "next";
import { Inter, Oswald } from "next/font/google";
import { PwaRegistration } from "./pwa";
import { TrackerProvider } from "@/components/tracker-state";
import "./globals.css";
import "../styles/ds.css";

const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-sans", display: "swap" });
const oswald = Oswald({ subsets: ["latin", "cyrillic"], weight: ["500", "600", "700"], variable: "--font-display", display: "swap" });

export const metadata: Metadata = {
  title: "Ритм",
  description: "Личный трекер привычек, тренировок и наблюдений.",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/favicon.ico", sizes: "16x16 32x32 48x48" }, { url: "/icon.svg", type: "image/svg+xml" }, { url: "/icon-192.png", sizes: "192x192", type: "image/png" }], apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }], shortcut: "/favicon.ico" },
  appleWebApp: { capable: true, title: "Ритм", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0E1118",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body className={`${inter.variable} ${oswald.variable}`}>
        <PwaRegistration />
        <TrackerProvider demoMode={process.env.RITM_DEMO_MODE === "1" && process.env.VERCEL !== "1"}>{children}</TrackerProvider>
      </body>
    </html>
  );
}
