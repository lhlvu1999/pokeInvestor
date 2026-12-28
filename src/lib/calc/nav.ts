/**
 * The app's map (pure): every page, grouped by what you are doing rather than by how it was built, and which entry a
 * page address belongs to. The sidebar, the phone menu and the trail at the top of a page all read from here.
 */

export type NavIcon =
  | "home" | "ask" | "items" | "history" | "watch" | "offer" | "share"
  | "reports" | "sets" | "calendar" | "creators" | "wallet" | "swap" | "target"
  | "pie" | "market" | "search" | "compare" | "simulate" | "settings" | "admin";

export type NavItem = { href: string; label: string; description: string; icon?: NavIcon };

export type NavGroup = {
  id: string;
  /** Empty for the ungrouped entries at the top and bottom. */
  label: string;
  /** Open before you have touched it. A closed group still opens by itself while you are on one of its pages. */
  open: boolean;
  items: NavItem[];
};

export const NAV: NavGroup[] = [
  {
    id: "top",
    label: "",
    open: true,
    items: [
      { href: "/", label: "Home", icon: "home", description: "Everything you own, how it is doing, and what needs you" },
      { href: "/ask", label: "Ask", icon: "ask", description: "Ask questions about your portfolio in plain English" },
    ],
  },
  {
    id: "cards",
    label: "Cards",
    open: true,
    items: [
      { href: "/items", label: "Items", icon: "items", description: "Every product you track, with stock, cost and market price" },
      { href: "/history", label: "Buys and sells", icon: "history", description: "Every transaction, newest first" },
      { href: "/watchlist", label: "Watchlist", icon: "watch", description: "Products you want to buy, with creator sentiment" },
      { href: "/offer", label: "Make an offer", icon: "offer", description: "Price a block of stock for a buyer and mark it sold" },
      { href: "/share", label: "Share", icon: "share", description: "Send a read-only snapshot of what you hold, with what you paid kept private" },
    ],
  },
  {
    id: "crypto",
    label: "Crypto",
    open: true,
    items: [
      { href: "/crypto", label: "Portfolio", icon: "wallet", description: "Coins you hold, what they cost and what they are worth" },
      { href: "/crypto/transactions", label: "Buys and sells", icon: "swap", description: "Log and review your crypto buys and sells" },
      { href: "/crypto/analysis", label: "Analysis", icon: "pie", description: "How your coins are spread, how they have done and how they move" },
      { href: "/crypto/plan", label: "Plan", icon: "target", description: "Your target mix and your own notes on each coin" },
      { href: "/crypto/watch", label: "Price watches", icon: "watch", description: "Price targets you want to be alerted on" },
      { href: "/crypto/market", label: "Market", icon: "market", description: "The biggest coins with their prices and charts" },
      { href: "/crypto/coin", label: "Research", icon: "search", description: "Look up any coin: size, supply, highs and lows, trend and risk" },
      { href: "/crypto/compare", label: "Compare", icon: "compare", description: "Put two or more coins side by side" },
      { href: "/crypto/simulate", label: "Simulator", icon: "simulate", description: "What different ways of buying would have done, over 30 days to 4 years" },
    ],
  },
  {
    id: "reports",
    label: "Card reports",
    open: false,
    items: [
      { href: "/analytics", label: "Overview", icon: "reports", description: "Win rate, margins, price movers and open positions" },
      { href: "/analytics/returns", label: "Returns", description: "Yearly return on each position, from a starting point you choose" },
      { href: "/analytics/vs-market", label: "Against the market", description: "How much of your result is you and how much is the market" },
      { href: "/analytics/buying", label: "Buying", description: "What you paid against the market price on the day, and what came next" },
      { href: "/analytics/selling", label: "Selling", description: "Where in its range the price stood when you sold, and what it did next" },
      { href: "/analytics/realizable", label: "Realizable value", description: "What your stock would probably bring in, going by your past sales" },
      { href: "/analytics/exposure", label: "Exposure", description: "What your stock is made of, and how far prices like it have moved" },
      { href: "/analytics/slabs", label: "Slabs", description: "Your graded slabs against the same card ungraded" },
      { href: "/analytics/jp-us", label: "Japan and US prices", description: "Where a slab's SNKRDUNK ask and its US asking price differ" },
      { href: "/analytics/annual", label: "Yearly", description: "What you sold each year and earned, with a sales download" },
    ],
  },
  {
    id: "sets",
    label: "Sets and creators",
    open: false,
    items: [
      { href: "/catalog", label: "Sets", icon: "sets", description: "Every English and Japanese set with its value, top cards and sealed prices" },
      { href: "/catalog/insights", label: "Set trends", description: "Market indexes for sets and sealed products, and how prices age after release" },
      { href: "/catalog/calendar", label: "Release calendar", icon: "calendar", description: "Sets coming up and just out, with prices and what earlier launches did" },
      { href: "/insights", label: "Creator insights", icon: "creators", description: "What creators are saying about products you hold" },
      { href: "/sources", label: "Creator channels", description: "YouTube channels the pipeline reads" },
    ],
  },
  {
    id: "system",
    label: "",
    open: true,
    items: [
      { href: "/settings", label: "Settings", icon: "settings", description: "Display currency, cost method, backup and price sources" },
      { href: "/admin", label: "Admin", icon: "admin", description: "Pipeline prompts, mentions and maintenance" },
    ],
  },
];

/** Pages without an entry of their own, and the entry they belong to. */
const BELONGS_TO: Record<string, string> = {
  "/transactions": "/history",
  "/import": "/history",
  "/stock-count": "/items",
  "/catalog/links": "/items",
  "/analytics/stock": "/analytics",
};

export const matchesPath = (pathname: string, href: string): boolean =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

export type Place = { group: NavGroup; item: NavItem };

/** The entry a page belongs to: the most specific match, so /catalog/insights is "Set trends", not "Sets". */
export function placeOf(pathname: string): Place | null {
  let target = pathname;
  for (const [from, to] of Object.entries(BELONGS_TO)) if (matchesPath(pathname, from)) target = to;
  let best: Place | null = null;
  for (const group of NAV) {
    for (const item of group.items) {
      if (matchesPath(target, item.href) && (!best || item.href.length > best.item.href.length)) best = { group, item };
    }
  }
  return best;
}

/** The four destinations on the phone's bottom bar; everything else is one tap away under Menu. */
export const TABS: { href: string; label: string; icon: NavIcon; groups: string[] }[] = [
  { href: "/", label: "Home", icon: "home", groups: ["top"] },
  { href: "/items", label: "Cards", icon: "items", groups: ["cards"] },
  { href: "/crypto", label: "Crypto", icon: "wallet", groups: ["crypto"] },
  { href: "/analytics", label: "Reports", icon: "reports", groups: ["reports"] },
];

/** Pages whose name or group has a word starting with what was typed; name matches first. */
export function searchPages(query: string, limit = 5): (NavItem & { group: string })[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const starts = (text: string, w: string) => text.toLowerCase().split(/[^a-z0-9]+/).some((t) => t.startsWith(w));
  const scored = NAV.flatMap((g) =>
    g.items.flatMap((i) => {
      if (!words.every((w) => starts(`${i.label} ${g.label}`, w))) return [];
      return [{ item: { ...i, group: g.label }, score: words.every((w) => starts(i.label, w)) ? 0 : 1 }];
    }),
  );
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((s) => s.item);
}
