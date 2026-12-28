"use client";

/**
 * Fill in the simulator or the comparison from a sentence. Claude reads the sentence; the server checks every value
 * and works out the sums. What it understood stays on screen next to the filled-in page, so a misreading is easy to see.
 */

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button, Card, TextInput } from "@/components/ui";
import { MAX_QUESTION } from "@/lib/calc/assistant";
import { SignInHelp } from "./SignInHelp";

type Outcome = { read: string[]; leftOut: string[] } | { error: string; signIn: boolean };

export function DescribeIt({ page, label, placeholder }: { page: "simulate" | "compare"; label: string; placeholder: string }) {
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [opening, open] = useTransition();
  const stopper = useRef<AbortController | null>(null);
  useEffect(() => () => stopper.current?.abort(), []);

  async function submit() {
    if (!text.trim() || reading) return;
    setReading(true);
    setOutcome(null);
    const stop = new AbortController();
    stopper.current = stop;
    let result: Outcome;
    let href: string | null = null;
    try {
      const res = await fetch("/api/assistant/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page, text }), signal: stop.signal });
      const j = await res.json();
      if (res.ok) {
        href = j.href;
        result = { read: j.read, leftOut: j.leftOut };
      } else result = { error: j.error ?? "Could not work that out. Try again.", signIn: j.signIn === true };
    } catch {
      result = { error: "Could not reach the app. Check that it is still running, then try again.", signIn: false };
    }
    if (stop.signal.aborted) {
      setReading(false);
      return;
    }
    setReading(false);
    setOutcome(result);
    if (href) {
      const to = href;
      open(() => router.push(to, { scroll: false }));
    }
  }

  return (
    <Card className="p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <div className="mt-2 flex gap-2">
          <TextInput id={id} value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_QUESTION} placeholder={placeholder} className="flex-1 min-w-0" />
          {reading ? (
            <Button type="button" variant="secondary" onClick={() => stopper.current?.abort()}>
              Stop
            </Button>
          ) : (
            <Button type="submit" variant="secondary" disabled={!text.trim() || opening}>
              Fill it in
            </Button>
          )}
        </div>
      </form>
      <div role="status" className="text-xs">
        {reading && <p className="mt-2 text-zinc-500">Claude is reading your sentence…</p>}
        {outcome && "read" in outcome && (
          <div className="mt-2 text-zinc-600 dark:text-zinc-300">
            <p>
              <span className="font-medium">{opening ? "Filling in: " : "Filled in: "}</span>
              {outcome.read.join(" · ")}
            </p>
            {outcome.leftOut.length > 0 && <p className="mt-1 text-amber-700 dark:text-amber-400">Left out: {outcome.leftOut.join("; ")}</p>}
          </div>
        )}
        {outcome && "error" in outcome && (
          <div className="mt-2 text-sm text-rose-600 dark:text-rose-400">
            {outcome.error}
            {outcome.signIn && <SignInHelp />}
          </div>
        )}
      </div>
    </Card>
  );
}
