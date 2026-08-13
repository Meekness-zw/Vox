import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

// Geist for interface text and Geist Mono for figures: one family, so the
// dashboard's tables, numbers and labels stay legible at small sizes and the
// two faces share metrics instead of clashing.
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Auvryx — AI Voice & Chat Agents",
    template: "%s · Auvryx",
  },
  description:
    "AI voice and chat agents that answer calls, reply to messages, book appointments, and support Twilio SMS — 24/7.",
  // Tab and home-screen icons come from ./icon.png and ./apple-icon.png via
  // Next's file convention. The raw symbol is not used directly: it is 243x147,
  // so browsers would squash it, and its black mark vanishes on a dark tab.
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">
        {children}
      </body>
    </html>
  );
}
