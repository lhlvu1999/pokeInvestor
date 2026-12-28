"use client";

/**
 * Ask Claude about the page you are looking at. The browser sends the page's address and the conversation; the server
 * gathers the figures itself. The conversation lives only here and is gone when you leave the page or change its settings.
 */

import { useEffect, useRef, useState } from "react";
import { Button, Card, TextInput } from "@/components/ui";
import { answerBlocks, type Span } from "@/lib/calc/answer_text";
import { MAX_QUESTION, type AssistantPage, type ChatTurn } from "@/lib/calc/assistant";
import { SignInHelp } from "./SignInHelp";

type Failure = { message: string; signIn: boolean };

const Spans = ({ of }: { of: Span[] }) => of.map((s, i) => (s.bold ? <strong key={i} className="font-semibold">{s.text}</strong> : s.text));

function Answer({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2.5 text-sm leading-relaxed max-w-3xl">
      {answerBlocks(text).map((b, i) =>
        b.kind === "text" ? (
          <p key={i}>
            <Spans of={b.spans} />
          </p>
        ) : (
          <ul key={i} className="list-disc pl-5 space-y-1">
            {b.items.map((item, k) => (
              <li key={k}>
                <Spans of={item} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

const post = (body: object, signal?: AbortSignal) =>
  fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });

const NO_ANSWER = "The answer stopped early. Check that the app is still running, then try again.";

export function AskClaude({ page, query, suggestions }: { page: AssistantPage; /** The page's own settings, as its address has them. */ query: string; suggestions: string[] }) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  /** The answer so far while one is being written; null when idle. */
  const [writing, setWriting] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sent, setSent] = useState<{ open: boolean; text: string | null }>({ open: false, text: null });
  const stopper = useRef<AbortController | null>(null);
  const busy = writing != null;

  useEffect(() => () => stopper.current?.abort(), []);

  async function send(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    // A question that failed is asked again rather than left hanging in the conversation.
    const before = turns.at(-1)?.role === "user" ? turns.slice(0, -1) : turns;
    const next: ChatTurn[] = [...before, { role: "user", content: q }];
    setTurns(next);
    setDraft("");
    setFailure(null);
    setWriting("");
    const stop = new AbortController();
    stopper.current = stop;
    let answer = "";
    let ended = false;
    let failed: Failure | null = null;
    try {
      const res = await post({ page, query, messages: next }, stop.signal);
      if (!res.ok || !res.body) {
        const e = await res.json().catch(() => ({}));
        failed = { message: e.error ?? "Could not ask Claude. Try again.", signIn: false };
      } else {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let rest = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const lines = (rest + value).split("\n");
          rest = lines.pop() ?? "";
          for (const line of lines) {
            const m = JSON.parse(line) as { text?: string; done?: boolean; error?: string; signIn?: boolean };
            if (m.text) answer += m.text;
            if (m.error) failed = { message: m.error, signIn: m.signIn === true };
            if (m.done || m.error) ended = true;
          }
          setWriting(answer);
        }
        if (!ended) failed = { message: NO_ANSWER, signIn: false };
      }
    } catch {
      if (!stop.signal.aborted) failed = { message: NO_ANSWER, signIn: false };
    }
    if (stopper.current !== stop) return;
    stopper.current = null;
    if (answer) setTurns([...next, { role: "assistant", content: answer }]);
    else if (stop.signal.aborted) {
      // Stopped before anything was written: put the question back to edit.
      setTurns(before);
      setDraft(q);
    }
    setFailure(failed);
    setWriting(null);
  }

  async function showSent() {
    if (sent.text != null || sent.open) return setSent((s) => ({ ...s, open: !s.open }));
    setSent({ open: true, text: null });
    try {
      const res = await post({ page, query, preview: true });
      const j = await res.json();
      setSent({ open: true, text: j.facts ?? j.error ?? "Could not read it." });
    } catch {
      setSent({ open: true, text: "Could not read it. Check that the app is still running." });
    }
  }

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-sm font-semibold">Ask Claude about this page</h2>
          <p className="text-xs text-zinc-500 mt-0.5 max-w-2xl">
            It explains the figures here and does not advise. It can be wrong, so trust the page over the answer. Your question, these figures and your crypto holdings go to the Claude
            account this app is signed in to.
          </p>
        </div>
        <button type="button" onClick={showSent} aria-expanded={sent.open} className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100">
          {sent.open ? "Hide what is sent" : "See what is sent"}
        </button>
      </div>

      {sent.open && (
        <pre tabIndex={0} aria-label="What is sent to Claude" className="mt-3 max-h-80 overflow-auto rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 p-3 text-xs whitespace-pre-wrap break-words">
          {sent.text ?? "Reading…"}
        </pre>
      )}

      {(turns.length > 0 || busy) && (
        <div className="mt-4 flex flex-col gap-4">
          {turns.map((t, i) =>
            t.role === "user" ? (
              <p key={i} className="self-start max-w-3xl rounded-lg bg-accent/10 px-3 py-2 text-sm whitespace-pre-wrap break-words">
                <span className="sr-only">You asked: </span>
                {t.content}
              </p>
            ) : (
              <Answer key={i} text={t.content} />
            ),
          )}
          {busy && (writing === "" ? <p className="text-sm text-zinc-500 motion-safe:animate-pulse">Reading the page…</p> : <Answer text={writing} />)}
        </div>
      )}

      {failure && (
        <div role="alert" className="mt-4 text-sm text-rose-600 dark:text-rose-400">
          {failure.message}
          {failure.signIn && <SignInHelp />}
        </div>
      )}

      {turns.length === 0 && !busy && (
        <div className="mt-4 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-sm text-left hover:bg-zinc-100 dark:hover:bg-zinc-800">
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        <TextInput
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_QUESTION}
          placeholder={turns.length > 0 ? "Ask a follow-up…" : "Or ask your own question…"}
          aria-label="Your question about this page"
          className="flex-1 min-w-0"
        />
        {busy ? (
          <Button type="button" variant="secondary" onClick={() => stopper.current?.abort()}>
            Stop
          </Button>
        ) : (
          <Button type="submit" disabled={!draft.trim()}>
            Ask
          </Button>
        )}
      </form>
      <p role="status" className="sr-only">
        {busy ? "Claude is answering." : turns.at(-1)?.role === "assistant" ? "Claude has answered." : ""}
      </p>
    </Card>
  );
}
