import type { Metadata } from "next";
import { Geist, Geist_Mono, Sora } from "next/font/google";
import { LiquidRipple } from "@/components/liquid-ripple";
import "./globals.css";

// Type system: Sora SemiBold for headings, Geist for body and interface text,
// and Geist Mono for small labels and figures.
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  weight: ["600"],
  display: "swap",
});

export const metadata: Metadata = {
  // The browser tab just says Auvryx on every page, whatever the page calls itself.
  title: {
    default: "Auvryx",
    template: "Auvryx",
  },
  description:
    "Auvryx answers your calls, chat, WhatsApp and SMS 24/7 and books appointments. From Growth up, it becomes a Business AI: bookkeeping, invoices, marketing and meetings with your AI.",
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
      className={`${geistSans.variable} ${geistMono.variable} ${sora.variable} h-full antialiased`}
      // Lets Next turn smooth scrolling off during route changes, so only
      // in-page jumps to a section glide.
      data-scroll-behavior="smooth"
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">
        <LiquidRipple />
        {children}
      </body>
    </html>
  );
}
