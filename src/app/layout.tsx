import type { Metadata } from "next";
import { Geist, Geist_Mono, Sora } from "next/font/google";
import { LiquidRipple } from "@/components/liquid-ripple";
import "./globals.css";
import { SITE_DESCRIPTION, SITE_KEYWORDS, SITE_URL } from "@/lib/site";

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
  metadataBase: new URL(SITE_URL),
  // The browser tab just says Auvryx on every page, whatever the page calls itself.
  title: {
    default: "Auvryx",
    template: "Auvryx",
  },
  applicationName: "Auvryx",
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  authors: [{ name: "Auvryx", url: SITE_URL }],
  creator: "Auvryx",
  publisher: "Auvryx",
  category: "technology",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "Auvryx",
    url: SITE_URL,
    title: "Auvryx: AI receptionist and Business AI",
    description: SITE_DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Auvryx: AI receptionist and Business AI",
    description: SITE_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
  },
  // Optional extra Search Console check (the domain is already verified by DNS).
  verification: process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : undefined,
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
