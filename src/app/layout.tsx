import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RMC Cloud — Dispatch, Shelf-Life Control & Material Stock",
  description: "Phase 1 Ready-Mix Concrete plant dispatch, live concrete shelf-life countdown, GPS tracking, e-POD, and automated stock ledger.",
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Noto+Sans:wght@400;500;600;700;800&family=Noto+Sans+Devanagari:wght@400;600;700&family=Noto+Sans+Telugu:wght@400;600;700&display=swap"
        />
      </head>
      <body
        className="antialiased min-h-screen bg-slate-50 text-slate-900"
        style={{
          fontFamily:
            '"Noto Sans", "Noto Sans Telugu", "Noto Sans Devanagari", system-ui, sans-serif',
        }}
      >
        {children}
      </body>
    </html>
  );
}
