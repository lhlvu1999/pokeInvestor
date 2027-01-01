/**
 * Sign the app's assistant in to Claude, with its own sign-in.
 *
 *   npm run claude:login             sign in (opens a private browser window, so that it asks which account)
 *   npm run claude:login -- status   say whether it is signed in
 *   npm run claude:login -- logout   sign it out
 *
 * The sign-in is kept in ~/.poke-investor/claude, apart from the one `claude` uses everywhere else on this computer, so
 * a work account there is not used for this and is not changed. What you ask, with the page's figures and your crypto
 * holdings, goes to the account you choose here.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { assistantKey, childEnv, PROVIDERS, signedInAs } from "../src/lib/calc/assistant";
import { assistantCommand, assistantFolders } from "../src/lib/server/assistant";

const what = process.argv[2] ?? "login";
if (!["login", "status", "logout"].includes(what)) {
  console.error("Use: npm run claude:login [-- status | logout]");
  process.exit(1);
}
const command = assistantCommand("claude");
if (!command) {
  console.error("Claude Code is not installed here. See https://code.claude.com/docs/en/setup, then run this again.");
  process.exit(1);
}
if (what === "login") console.log("Signing this app in to Claude. Pick the account you want your crypto questions to go to.\n");
const folders = assistantFolders("claude");
// This is about the sign-in only, so the API key is left out: with it, Claude would report on the key instead.
const { keyVar } = PROVIDERS.claude;
const options = { cwd: folders.run, env: childEnv(PROVIDERS.claude, { ...process.env, [keyVar]: undefined }, folders.signIn) as NodeJS.ProcessEnv };
if (assistantKey(PROVIDERS.claude, process.env)) console.error(`Note: .env has an API key (${keyVar}), so the app uses that and not this sign-in.\n`);
else if (process.env.ASSISTANT?.trim().toLowerCase() === "key") console.error(`Note: .env says ASSISTANT=key, so the app waits for an API key (${keyVar}) and does not use this sign-in.\n`);

// The everyday browser may be signed in to a work account, and then the page takes that one without asking.
const privateWindow = join(__dirname, "open-private.sh");
if (what === "login" && process.platform === "darwin" && spawnSync(privateWindow).status === 0) options.env.BROWSER = privateWindow;

const r = spawnSync(command, ["auth", what], { ...options, stdio: "inherit" });

// Say which account it was.
if (what === "login" && r.status === 0) {
  const status = spawnSync(command, ["auth", "status"], { ...options, encoding: "utf8" });
  const account = signedInAs(status.stdout ?? "");
  if (account) {
    console.log(`\nSigned in as ${account.who}.`);
    if (account.company) {
      console.log(
        "This is a company account: your questions and crypto holdings would go through it, and your company may be able to see them.\n" +
          "To use another one: npm run claude:login -- logout, then npm run claude:login. If it picks this account again by itself,\n" +
          "your company probably manages this computer or its browser: sign out, and ask them which accounts you may use here.",
      );
    }
  }
}
process.exit(r.status ?? 1);
