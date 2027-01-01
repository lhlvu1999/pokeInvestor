/** How to sign the app in to Claude, shown when it turns out not to be. */
export function SignInHelp() {
  return (
    <p className="mt-1 text-zinc-600 dark:text-zinc-300">
      On the computer that runs the app, open a terminal in its folder and run{" "}
      <code className="rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-xs">npm run claude:login</code>, then ask again. The app keeps its own sign-in, so you choose which Claude account
      it uses. Or put a Claude API key in the app&apos;s <code className="rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-xs">.env</code> file as ASSISTANT_CLAUDE_KEY and restart the app.
    </p>
  );
}
