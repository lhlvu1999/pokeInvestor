/**
 * Runs the app for the other devices on your Wi-Fi (a phone, a tablet, another computer).
 *
 *   npm run wifi                 build the current code, then serve it
 *   npm run wifi -- --no-build   serve the last build again (starts at once)
 *
 * It refuses to start without APP_PASSWORD in .env, so the app is never open to the network by
 * accident. This is the production version: faster than `npm run dev`, which also turns away
 * some of what another device asks for. Stop it with Ctrl-C.
 *
 * While it runs, a Mac also announces a short name on the Wi-Fi, http://poke.local (set APP_WIFI_NAME
 * in .env for another), and follows the computer's address if that changes. The computer itself is
 * not renamed, and the name is gone when this stops.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { portRedirect, wifiAddresses, wifiBlocker, wifiName } from "../src/lib/calc/wifi";

const NEXT = "node_modules/next/dist/bin/next";
const port = process.env.PORT || "3000";

const blocker = wifiBlocker(process.env);
if (blocker) {
  console.error(`Not started. ${blocker}\nAdd a line APP_PASSWORD=... (at least 8 characters) to .env, then run this again.`);
  process.exit(1);
}

if (!process.argv.includes("--no-build")) {
  const built = spawnSync(process.execPath, [NEXT, "build"], { stdio: "inherit" });
  if (built.status !== 0) process.exit(built.status ?? 1);
} else if (!existsSync(".next/BUILD_ID")) {
  console.error("There is no build yet. Run it once without --no-build.");
  process.exit(1);
}

const name = wifiName(process.env);
if (!name) {
  console.error("Not started. APP_WIFI_NAME can only have letters, numbers and hyphens, such as poke.");
  process.exit(1);
}
const addressNow = () => wifiAddresses(networkInterfaces())[0] ?? null;

/** Announces the short name for one address. Only a Mac has the tool for it (dns-sd). */
let announcer: ChildProcess | null = null;
let announced: string | null = null;
function announce() {
  const address = addressNow();
  if (process.platform !== "darwin" || address === announced) return;
  announcer?.kill();
  announcer = address
    ? spawn("dns-sd", ["-P", "Poke Investor", "_http._tcp", "local", port, name!, address], { stdio: "ignore" })
    : null;
  announcer?.on("error", () => {});
  announced = address;
}
announce();
const watch = setInterval(announce, 15_000);

/** The plain address, without ":3000", leads to the app. Left out when something else has that door. */
const door = createServer((req, res) => {
  res.writeHead(307, { Location: portRedirect(req.headers.host, req.url, port, name!), "Cache-Control": "no-store" });
  res.end();
});

const app = spawn(process.execPath, [NEXT, "start", "-H", "0.0.0.0", "-p", port], { stdio: "inherit" });

function tell(plain: boolean) {
  const at = (host: string) => `  http://${host}${plain ? "" : `:${port}`}`;
  const address = addressNow();
  if (!address) return console.log("\nThis computer has no home network address right now. Is it on Wi-Fi?\n");
  const lines = [...(process.platform === "darwin" ? [at(name!)] : []), `  http://${address}:${port}`];
  console.log(`\nOn a device on the same Wi-Fi, open:\n${lines.join("\n")}\n`);
}
door.once("error", () => tell(false));
door.listen(80, "0.0.0.0", () => tell(true));

function stop() {
  clearInterval(watch);
  announcer?.kill();
  door.close();
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => app.kill(signal));
app.on("exit", (code) => {
  stop();
  process.exit(code ?? 0);
});
