import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { GlobalSearch } from "@/components/GlobalSearch";
import { AddTransactionButton, SectionNav, SubNav } from "@/components/Nav";
import { ToastProvider } from "@/components/Toast";
import { ItemDrawerProvider } from "@/components/ItemDrawer";
import { ThemeToggle } from "@/components/ThemeToggle";
import { HideOnLogin } from "@/components/HideOnLogin";
import { SignOutButton } from "@/components/SignOutButton";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import {
  APP_NAME,
  SHORT_NAME,
  THEME_DARK,
  THEME_LIGHT,
  iconPath,
} from "@/lib/calc/pwa";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Simple profit tracker for Pokemon card inventory",
  // Added to a phone's home screen it opens as its own window, with its own icon.
  appleWebApp: { capable: true, title: SHORT_NAME, statusBarStyle: "default" },
  icons: {
    icon: [{ url: iconPath("192"), sizes: "192x192", type: "image/png" }],
    apple: [{ url: iconPath("180"), sizes: "180x180", type: "image/png" }],
  },
};

// The browser's own chrome (address bar, status bar) takes the app's colour.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_LIGHT },
    { media: "(prefers-color-scheme: dark)", color: THEME_DARK },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      // data-theme is set by the inline script before React hydrates.
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        <ToastProvider>
          <ItemDrawerProvider>
            <HideOnLogin>
            <header className="border-b border-zinc-200/80 dark:border-zinc-800 bg-white/85 dark:bg-zinc-950/85 backdrop-blur sticky top-0 z-10">
              {/* Row 1 — brand + top-level sections */}
              <div className="mx-auto max-w-screen-2xl px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
                <Link
                  href="/"
                  className="flex items-center gap-2 font-semibold tracking-tight"
                >
                  <Logo />
                  <span className="hidden sm:inline">Poke Investor</span>
                </Link>
                <div className="flex-1 max-w-md ml-2 hidden md:block">
                  <GlobalSearch />
                </div>
                <div className="flex items-center gap-1 sm:gap-2">
                  <SectionNav />
                  <ThemeToggle />
                  <SignOutButton />
                  <AddTransactionButton />
                </div>
              </div>
              {/* Row 2 — sub-tabs for the active section */}
              <div className="border-t border-zinc-200/60 dark:border-zinc-800/60">
                <div className="mx-auto max-w-screen-2xl px-4 sm:px-6 h-11 flex items-center">
                  <SubNav />
                </div>
              </div>
            </header>
            </HideOnLogin>
            <main className="flex-1 mx-auto w-full max-w-screen-2xl px-4 sm:px-6 py-8">
              {children}
            </main>
          </ItemDrawerProvider>
        </ToastProvider>
      </body>
    </html>
  );
}

/**
 * Inline SVG glyph. Sized to sit inline with the brand text in the header.
 * Uses currentColor so it picks up dark-mode appropriately.
 */
function Logo() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="text-zinc-900 dark:text-zinc-100"
    >
      <rect
        x="2.5"
        y="2.5"
        width="19"
        height="19"
        rx="5"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M7 16 11 10 14 13 17 8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}
