import type { Metadata } from "next";
import { Noto_Sans, Noto_Sans_Devanagari, Noto_Sans_Telugu } from "next/font/google";
import "./globals.css";

const notoSans = Noto_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-noto-sans",
  display: "swap",
});

const notoTelugu = Noto_Sans_Telugu({
  subsets: ["telugu"],
  weight: ["400", "600", "700"],
  variable: "--font-noto-telugu",
  display: "swap",
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "600", "700"],
  variable: "--font-noto-devanagari",
  display: "swap",
});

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
    <html
      lang="en"
      className={`${notoSans.variable} ${notoTelugu.variable} ${notoDevanagari.variable}`}
    >
      <body
        className="antialiased min-h-screen bg-slate-50 text-slate-900"
        style={{
          fontFamily:
            "var(--font-noto-sans), var(--font-noto-telugu), var(--font-noto-devanagari), system-ui, sans-serif",
        }}
      >
        {children}
      </body>
    </html>
  );
}
