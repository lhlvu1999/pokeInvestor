import { describe, expect, it } from "vitest";
import {
  ICON_VARIANTS,
  MANIFEST_PATH,
  buildManifest,
  iconPath,
  isIconVariant,
  isPwaPublicPath,
  markShare,
} from "./pwa";
import { isPublicPath } from "./auth";

describe("icon variants", () => {
  it("knows exactly the variants it serves", () => {
    for (const v of Object.keys(ICON_VARIANTS)) expect(isIconVariant(v)).toBe(true);
    for (const v of ["", "256", "constructor", "__proto__", "toString", "180x180"]) {
      expect(isIconVariant(v)).toBe(false);
    }
  });
  it("keeps the mark smaller where the icon can be masked", () => {
    expect(markShare("maskable")).toBeLessThan(markShare("512"));
    expect(markShare("maskable")).toBeLessThanOrEqual(0.5);
  });
});

describe("isPwaPublicPath", () => {
  it("lets the manifest and the icons through", () => {
    expect(isPwaPublicPath(MANIFEST_PATH)).toBe(true);
    expect(isPwaPublicPath("/manifest.webmanifest/")).toBe(true);
    for (const v of Object.keys(ICON_VARIANTS)) {
      expect(isPwaPublicPath(`/pwa-icon/${v}`)).toBe(true);
    }
  });
  it("lets nothing else through", () => {
    for (const p of [
      "/",
      "/items",
      "/manifest.json",
      "/manifest.webmanifest/x",
      "/pwa-icon",
      "/pwa-icon/",
      "/pwa-icon/256",
      "/pwa-icon/192/extra",
      "/pwa-icon/../items",
      "/api/anything",
      "/pwa-icons/192",
    ]) {
      expect(isPwaPublicPath(p)).toBe(false);
    }
  });
  it("is part of the login gate's public paths, and the gate's old ones still are", () => {
    expect(isPublicPath("/manifest.webmanifest")).toBe(true);
    expect(isPublicPath("/pwa-icon/512")).toBe(true);
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/items")).toBe(false);
  });
});

describe("buildManifest", () => {
  const m = buildManifest();
  it("installs as its own window starting at the dashboard", () => {
    expect(m).toMatchObject({ display: "standalone", start_url: "/", scope: "/", id: "/" });
  });
  it("has the icon sizes Chrome asks for, one of them maskable", () => {
    expect(m.icons.map((i) => i.sizes)).toEqual(
      expect.arrayContaining(["192x192", "512x512"]),
    );
    expect(m.icons.filter((i) => i.purpose === "maskable")).toHaveLength(1);
  });
  it("points every icon at a path the icon route serves", () => {
    const all = [...m.icons, ...m.shortcuts.flatMap((s) => s.icons)];
    for (const i of all) {
      expect(isPwaPublicPath(i.src)).toBe(true);
      expect(i.type).toBe("image/png");
    }
    expect(iconPath("192")).toBe("/pwa-icon/192");
  });
  it("offers logging a buy and a sale, pointing at the transaction form", () => {
    const urls = m.shortcuts.map((s) => s.url);
    expect(urls).toContain("/transactions/new?type=buy");
    expect(urls).toContain("/transactions/new?type=sell");
    for (const s of m.shortcuts) expect(s.url.startsWith("/")).toBe(true);
  });
  it("keeps short names short enough for a home screen", () => {
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    for (const s of m.shortcuts) expect(s.short_name.length).toBeLessThanOrEqual(12);
  });
});

describe("the login gate with a password set", () => {
  it("answers the manifest and icons without a session, and still turns real pages away", async () => {
    const { vi } = await import("vitest");
    const { NextRequest } = await import("next/server");
    vi.stubEnv("APP_PASSWORD", "a-long-enough-password-for-tests");
    vi.stubEnv("APP_SESSION_SECRET", "a-long-enough-secret-for-tests-0123456789");
    try {
      const { proxy } = await import("../../proxy");
      const ask = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`));
      // Let through: Next marks a pass-through with this header and no redirect.
      for (const p of ["/manifest.webmanifest", "/pwa-icon/192", "/pwa-icon/maskable"]) {
        const res = await ask(p);
        expect(res.headers.get("x-middleware-next"), p).toBe("1");
      }
      // Turned away: a page goes to the login screen, not through.
      for (const p of ["/items", "/", "/pwa-icon/256", "/pwa-icon", "/api/export/backup"]) {
        const res = await ask(p);
        expect(res.headers.get("x-middleware-next"), p).toBeNull();
        expect([307, 401], p).toContain(res.status);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
