import { describe, expect, it } from "vitest";
import { portRedirect, wifiAddresses, wifiBlocker, wifiName } from "./wifi";

const v4 = (address: string, internal = false) => ({ address, family: "IPv4", internal });

describe("wifiAddresses", () => {
  it("lists the home address and leaves out this computer, Docker, a VPN and IPv6", () => {
    expect(
      wifiAddresses({
        lo0: [v4("127.0.0.1", true)],
        en0: [{ address: "fe80::1", family: "IPv6", internal: false }, v4("192.168.1.20")],
        bridge100: [v4("192.168.64.1")],
        docker0: [v4("172.17.0.1")],
        utun4: [v4("10.8.0.2")],
        en5: undefined,
      }),
    ).toEqual(["192.168.1.20"]);
  });

  it("leaves out a public address", () => {
    expect(wifiAddresses({ eth0: [v4("8.8.8.8"), v4("172.32.0.1"), v4("172.31.0.1")] })).toEqual(["172.31.0.1"]);
  });
});

describe("wifiBlocker", () => {
  it("refuses without a password, or with one that is too short", () => {
    expect(wifiBlocker({})).toMatch(/No password/);
    expect(wifiBlocker({ APP_PASSWORD: "   " })).toMatch(/No password/);
    expect(wifiBlocker({ APP_PASSWORD: "short" })).toMatch(/at least 8/);
  });

  it("allows it once a proper password is set", () => {
    expect(wifiBlocker({ APP_PASSWORD: "x".repeat(12) })).toBeNull();
  });
});

describe("wifiName", () => {
  it("is poke.local unless you choose another", () => {
    expect(wifiName({})).toBe("poke.local");
    expect(wifiName({ APP_WIFI_NAME: " My-Cards.local " })).toBe("my-cards.local");
  });

  it("refuses what cannot be a name", () => {
    for (const bad of ["my cards", "-poke", "poke-", "a.b", "x".repeat(64)]) expect(wifiName({ APP_WIFI_NAME: bad })).toBeNull();
  });
});

describe("portRedirect", () => {
  it("keeps the name and the page, and adds the port", () => {
    expect(portRedirect("poke.local", "/items?status=held", "3000", "poke.local")).toBe("http://poke.local:3000/items?status=held");
    expect(portRedirect("192.168.1.20:80", "/", "3000", "poke.local")).toBe("http://192.168.1.20:3000/");
  });

  it("never sends anyone to a name outside this network", () => {
    expect(portRedirect("evil.example.com", "/", "3000", "poke.local")).toBe("http://poke.local:3000/");
    expect(portRedirect(undefined, "http://evil.example.com/", "3000", "poke.local")).toBe("http://poke.local:3000/");
  });
});
