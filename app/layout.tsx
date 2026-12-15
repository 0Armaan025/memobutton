import type { Metadata, Viewport } from "next";
import ErrorBoundary from "@/components/ErrorBoundary";
import RegisterSW from "@/components/RegisterSW";
import Shell from "@/components/Shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "MEMOBUTTON — visual memory assistant",
  description:
    "AI-powered visual memory assistant. Local-only processing: your camera frames never leave the device.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "MEMOBUTTON" },
  applicationName: "MEMOBUTTON",
  other: { "theme-color": "#0b0d12" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b0d12",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <link rel="icon" href="/icons/icon-192.png" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </head>
      <body>
        <a
          href="#main-content"
          className="skip-link"
        >
          Skip to main content
        </a>
        <Shell>{children}</Shell>
        <RegisterSW />
      </body>
    </html>
  );
}
