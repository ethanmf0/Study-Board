import type { Metadata, Viewport } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";

export const metadata: Metadata = {
  title: "Study Board",
  robots: { index: false, follow: false, nocache: true },
  // Files live in public/ and are listed in middleware.ts so they load before sign-in. Bump ?v= when the icon changes.
  icons: {
    icon: [{ url: "/favicon.ico?v=2", sizes: "48x48" }, { url: "/icon.svg?v=2", type: "image/svg+xml", sizes: "any" }],
    apple: "/apple-icon.png?v=2",
  },
  appleWebApp: { capable: true, title: "Study", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#070a12" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
