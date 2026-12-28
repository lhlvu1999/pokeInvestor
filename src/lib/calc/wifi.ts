import { readAuthConfig } from "./auth";
import { hostName, isAllowedHost } from "./host_check";

/** One network address of this computer, as Node's `os.networkInterfaces()` lists it. */
export type NetAddress = { address: string; family: string | number; internal: boolean };

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/**
 * The addresses another device at home could open. Only real network cards (en0, eth0, wlan0…):
 * the ones Docker and a VPN make look private too, but a phone cannot reach them.
 */
export function wifiAddresses(cards: Record<string, NetAddress[] | undefined>): string[] {
  return Object.entries(cards)
    .filter(([name]) => /^(en|eth|wl)/.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter((a) => (a.family === "IPv4" || a.family === 4) && !a.internal && PRIVATE.test(a.address))
    .map((a) => a.address);
}

/** Why the app must not be opened to the network yet, or null when it may. */
export function wifiBlocker(env: Record<string, string | undefined>): string | null {
  const cfg = readAuthConfig(env);
  if (cfg.mode === "on") return null;
  if (cfg.mode === "broken") return cfg.reason;
  return "No password is set, so anyone on your Wi-Fi could open the app, see your finances and change them.";
}

/**
 * The short name announced on your Wi-Fi: "poke" makes http://poke.local. Set APP_WIFI_NAME to use
 * another. Null when what was set cannot be a name (letters, numbers and hyphens only).
 */
export function wifiName(env: Record<string, string | undefined>): string | null {
  const raw = (env.APP_WIFI_NAME ?? "").trim().toLowerCase().replace(/\.local$/, "") || "poke";
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(raw) ? `${raw}.local` : null;
}

/**
 * Where a visit to the plain address (no port) goes: the same name and page, on the app's port.
 * A name that is not this network's is never passed on; `fallback` is used in its place.
 */
export function portRedirect(host: string | undefined, path: string | undefined, port: string, fallback: string): string {
  const name = hostName(host);
  const to = name && !name.includes(":") && isAllowedHost(host ?? null, []) ? name : fallback;
  return `http://${to}:${port}${path?.startsWith("/") ? path : "/"}`;
}
