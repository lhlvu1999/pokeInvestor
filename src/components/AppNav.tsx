"use client";

/**
 * Finding your way around: the grouped sidebar on a computer, the bar along the bottom and its Menu on a phone, and the
 * short trail that says where you are. All three read the same map (`lib/calc/nav.ts`).
 */

import {
  ArrowLeftRight,
  BadgeDollarSign,
  CalendarDays,
  ChartColumn,
  ChartPie,
  ChevronDown,
  Clapperboard,
  Eye,
  FlaskConical,
  Globe,
  House,
  Layers,
  Menu,
  MessageCircleQuestionMark,
  Package,
  ReceiptText,
  Scale,
  Search,
  Settings,
  Share2,
  Target,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { NAV, placeOf, TABS, type NavGroup, type NavIcon, type NavItem } from "@/lib/calc/nav";
import { GlobalSearch } from "./GlobalSearch";
import { SlideOver } from "./SlideOver";

const ICONS: Record<NavIcon, LucideIcon> = {
  home: House,
  ask: MessageCircleQuestionMark,
  items: Package,
  history: ReceiptText,
  watch: Eye,
  offer: BadgeDollarSign,
  share: Share2,
  reports: ChartColumn,
  sets: Layers,
  calendar: CalendarDays,
  creators: Clapperboard,
  wallet: Wallet,
  swap: ArrowLeftRight,
  target: Target,
  pie: ChartPie,
  market: Globe,
  search: Search,
  compare: Scale,
  simulate: FlaskConical,
  settings: Settings,
  admin: Wrench,
};

// ── Which groups you have opened or closed, remembered in this browser ──────

const STORE_KEY = "nav.groups";
const STORE_EVENT = "nav-groups-change";

function readStore(): string {
  try {
    return localStorage.getItem(STORE_KEY) ?? "{}";
  } catch {
    return "{}";
  }
}

function subscribeStore(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(STORE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(STORE_EVENT, onChange);
  };
}

function parseStore(raw: string): Record<string, boolean> {
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === "object" && v !== null ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function useGroups() {
  const saved = parseStore(useSyncExternalStore(subscribeStore, readStore, () => "{}"));
  const toggle = (g: NavGroup) => {
    const next = { ...saved, [g.id]: !(saved[g.id] ?? g.open) };
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the choice just is not remembered.
    }
    window.dispatchEvent(new Event(STORE_EVENT));
  };
  return { isOpen: (g: NavGroup) => saved[g.id] ?? g.open, toggle };
}

// ── The list ───────────────────────────────────────────────────────────────

function Entry({ item, active, onNavigate }: { item: NavItem; active: boolean; onNavigate?: () => void }) {
  const Icon = item.icon ? ICONS[item.icon] : null;
  return (
    <li>
      <Link
        href={item.href}
        title={item.description}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        className={`relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors lg:py-1.5 ${
          active
            ? "bg-accent/10 font-medium text-accent before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5 before:rounded-full before:bg-accent"
            : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100"
        }`}
      >
        {Icon ? <Icon size={16} strokeWidth={1.75} aria-hidden className="shrink-0" /> : <span className="w-4 shrink-0" aria-hidden />}
        <span className="truncate">{item.label}</span>
      </Link>
    </li>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const place = placeOf(usePathname() ?? "/");
  const { isOpen, toggle } = useGroups();
  return (
    <nav aria-label="Pages" className="flex flex-1 flex-col gap-4 px-3 pb-4">
      {NAV.map((g) => {
        const here = place?.group.id === g.id;
        const open = here || isOpen(g);
        return (
          <div key={g.id} className={g.id === "system" ? "mt-auto border-t border-zinc-200/80 pt-3 dark:border-zinc-800" : ""}>
            {g.label &&
              (here ? (
                <div className="px-2.5 pb-1 text-xs font-medium text-zinc-900 dark:text-zinc-100">{g.label}</div>
              ) : (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggle(g)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  {g.label}
                  <ChevronDown size={14} aria-hidden className={`transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`} />
                </button>
              ))}
            {open && (
              <ul className="flex flex-col gap-0.5">
                {g.items.map((i) => (
                  <Entry key={i.href} item={i} active={place?.item.href === i.href} onNavigate={onNavigate} />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** The left column on a computer. `brand` is the logo and name. */
export function Sidebar({ brand }: { brand: React.ReactNode }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col overflow-y-auto border-r border-zinc-200/80 bg-white thin-scroll lg:flex dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex h-14 shrink-0 items-center px-5">{brand}</div>
      <NavList />
    </aside>
  );
}

/** "Cards / Items": where you are. The page's own heading says the rest. */
export function PageTrail() {
  const place = placeOf(usePathname() ?? "/");
  if (!place) return null;
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-sm text-zinc-500">
      {place.group.label && (
        <>
          <span className="hidden sm:inline">{place.group.label}</span>
          <span className="hidden text-zinc-300 sm:inline dark:text-zinc-700" aria-hidden>
            /
          </span>
        </>
      )}
      <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">{place.item.label}</span>
    </div>
  );
}

/** The bar along the bottom of a phone: four places and a Menu with everything else. */
export function TabBar() {
  const place = placeOf(usePathname() ?? "/");
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    document.getElementById("nav-menu-button")?.focus();
  };
  const here = TABS.find((t) => place && t.groups.includes(place.group.id) && !(t.href === "/" && place.item.href !== "/"));
  const cell = "flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors";
  return (
    <>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 flex h-[var(--tabbar)] border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden dark:border-zinc-800 dark:bg-zinc-950/95"
      >
        {TABS.map((t) => {
          const Icon = ICONS[t.icon];
          const active = here?.href === t.href;
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={`${cell} ${active ? "text-accent" : "text-zinc-500"}`}>
              <Icon size={20} strokeWidth={1.75} aria-hidden />
              {t.label}
            </Link>
          );
        })}
        <button id="nav-menu-button" type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={`${cell} ${here ? "text-zinc-500" : "text-accent"}`}>
          <Menu size={20} strokeWidth={1.75} aria-hidden />
          Menu
        </button>
      </nav>
      {open && (
        <SlideOver label="Menu" ariaLabel="All pages" onClose={close}>
          <div className="px-4 pb-3 pt-4">
            <GlobalSearch onDone={close} />
          </div>
          <NavList onNavigate={() => setOpen(false)} />
        </SlideOver>
      )}
    </>
  );
}
