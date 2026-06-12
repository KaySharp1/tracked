import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import OfflineBanner from "@/components/OfflineBanner"
import TrialBanner from "@/components/TrialBanner";
import ConditionalAppShell from "@/components/ConditionalAppShell";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "Trackify",
  description: "Agency Management Dashboard",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {/* Trial expiry banner — client component, only renders for trial plans near expiry */}
        <TrialBanner />
        {/* Offline/sync banner — client component, renders nothing when online+idle */}
        <OfflineBanner />
        <ConditionalAppShell>
          {children}
        </ConditionalAppShell>
      </body>
    </html>
  );
}
