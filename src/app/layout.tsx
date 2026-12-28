import type { Metadata, Viewport } from "next";
import { Geist_Mono, Manrope } from "next/font/google";
import Link from "next/link";
import { GlobalSearch } from "@/components/GlobalSearch";
import { PageTrail, Sidebar, TabBar } from "@/components/AppNav";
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

// Latin, extended Latin and Vietnamese: product and set names are often accented.
const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin", "latin-ext", "vietnamese"],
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
      className={`${manrope.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        <ToastProvider>
          <ItemDrawerProvider>
            <div className="flex flex-1">
              <HideOnLogin>
                <Sidebar brand={<Brand />} />
              </HideOnLogin>
              <div className="flex min-w-0 flex-1 flex-col">
                <HideOnLogin>
                  <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-zinc-200/80 bg-white/85 px-4 backdrop-blur sm:px-6 dark:border-zinc-800 dark:bg-zinc-950/85">
                    <Link href="/" aria-label={APP_NAME} className="shrink-0 lg:hidden">
                      <Logo />
                    </Link>
                    <PageTrail />
                    <div className="ml-auto hidden w-full max-w-sm md:block">
                      <GlobalSearch />
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0">
                      <ThemeToggle />
                      <SignOutButton />
                    </div>
                  </header>
                </HideOnLogin>
                <main className="mx-auto w-full max-w-screen-2xl flex-1 px-4 pt-6 pb-[calc(2rem+var(--tabbar))] sm:px-6 lg:px-8">
                  {children}
                </main>
              </div>
            </div>
            <HideOnLogin>
              <TabBar />
            </HideOnLogin>
          </ItemDrawerProvider>
        </ToastProvider>
      </body>
    </html>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
      <Logo />
      {APP_NAME}
    </Link>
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
      className="text-accent"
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
