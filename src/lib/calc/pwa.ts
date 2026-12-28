/**
 * What the app tells a phone (or a browser) about itself when it is added to the home
 * screen (pure: no network, no database): its name, colours, icons, and the shortcuts
 * offered on a long-press of the icon. The manifest route and the icon route read from
 * here, and so does the login gate, which must let the two of them through.
 */

export const APP_NAME = "Poke Investor";
/** The label under a home-screen icon, which a phone cuts off at about twelve characters. */
export const SHORT_NAME = "PokeInvestor";
const DESCRIPTION = "Track what you hold in Pokémon sealed products and graded cards.";

/** The page and status-bar colours: the app's dark background, and its light one. */
export const THEME_DARK = "#0b0d12";
export const THEME_LIGHT = "#f6f7fb";
/** The mark is the same periwinkle the portfolio chart's value line uses in dark mode. */
export const MARK_COLOR = "#7c8cff";

/**
 * The icon sizes served at `/pwa-icon/<variant>`. 180 is the one iPhones use for the home
 * screen; 192 and 512 are the pair Android and Chrome ask for; "maskable" is a 512 whose
 * mark stays well inside the middle, so a round or rounded-square mask cuts nothing off.
 */
export const ICON_VARIANTS = {
  "180": { size: 180, maskable: false },
  "192": { size: 192, maskable: false },
  "512": { size: 512, maskable: false },
  maskable: { size: 512, maskable: true },
} as const;

export type IconVariant = keyof typeof ICON_VARIANTS;

export function isIconVariant(v: string): v is IconVariant {
  return Object.prototype.hasOwnProperty.call(ICON_VARIANTS, v);
}

export const iconPath = (v: IconVariant) => `/pwa-icon/${v}`;

/** How wide the mark is, as a share of the icon: smaller when the icon may be masked. */
export function markShare(v: IconVariant): number {
  return ICON_VARIANTS[v].maskable ? 0.5 : 0.64;
}

export const MANIFEST_PATH = "/manifest.webmanifest";

/**
 * The manifest and the icons carry nothing private (a name, colours, a picture), and a
 * browser asks for them without the login cookie, so the login gate lets exactly these through.
 */
export function isPwaPublicPath(pathname: string): boolean {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (p === MANIFEST_PATH) return true;
  const m = p.match(/^\/pwa-icon\/([^/]+)$/);
  return m != null && isIconVariant(m[1]);
}

type ManifestIcon = {
  src: string;
  sizes: string;
  type: "image/png";
  purpose?: "any" | "maskable";
};

export type AppManifest = {
  id: string;
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: "standalone";
  background_color: string;
  theme_color: string;
  icons: ManifestIcon[];
  shortcuts: {
    name: string;
    short_name: string;
    description: string;
    url: string;
    icons: ManifestIcon[];
  }[];
};

const icon = (v: IconVariant, purpose: "any" | "maskable" = "any"): ManifestIcon => ({
  src: iconPath(v),
  sizes: `${ICON_VARIANTS[v].size}x${ICON_VARIANTS[v].size}`,
  type: "image/png",
  purpose,
});

export function buildManifest(): AppManifest {
  return {
    id: "/",
    name: APP_NAME,
    short_name: SHORT_NAME,
    description: DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: THEME_DARK,
    theme_color: THEME_DARK,
    icons: [icon("192"), icon("512"), icon("maskable", "maskable")],
    // What a long-press on the home-screen icon offers (Android and desktop Chrome):
    // logging a purchase or a sale is the thing done on the spot, at a shop or a table.
    shortcuts: [
      {
        name: "Log a buy",
        short_name: "Buy",
        description: "Record something you bought",
        url: "/transactions/new?type=buy",
        icons: [icon("192")],
      },
      {
        name: "Log a sale",
        short_name: "Sale",
        description: "Record something you sold",
        url: "/transactions/new?type=sell",
        icons: [icon("192")],
      },
      {
        name: "Items",
        short_name: "Items",
        description: "What you hold",
        url: "/items",
        icons: [icon("192")],
      },
    ],
  };
}
