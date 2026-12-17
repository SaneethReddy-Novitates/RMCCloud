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
      <body className="antialiased min-h-screen bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}
