import { explainPrompt, isAssistantPage, MAX_QUESTION, questionText, readTurns } from "@/lib/calc/assistant";
import { ask, assistantAvailable } from "@/lib/server/assistant";
import { factsFor } from "@/lib/server/assistant_page";
import { refuseCrossSite } from "@/lib/server/auth";

/**
 * POST /api/assistant: ask about a crypto page.
 *
 * Body: { page, query, messages } where `query` is the page's own address query. The answer is a stream of JSON lines:
 * {"text":"…"} pieces, then {"done":true} or {"error":"…","signIn":true?}.
 *
 * With { preview: true } instead of messages it answers { facts } at once: the exact text that would be sent. The
 * assistant is not started.
 */
const NO_STORE = { "Cache-Control": "no-store, no-transform" };
const refuse = (error: string, status: number) => Response.json({ error }, { status, headers: NO_STORE });

export async function POST(req: Request) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  if (!assistantAvailable()) return refuse("The assistant is not available on this computer.", 404);

  let body: { page?: unknown; query?: unknown; messages?: unknown; preview?: unknown };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return refuse("Invalid request.", 400);
  }
  const { page } = body;
  if (!isAssistantPage(page) || typeof body.query !== "string" || body.query.length > 2000) return refuse("Invalid request.", 400);
  const turns = body.preview === true ? null : readTurns(body.messages);
  if (body.preview !== true && !turns) return refuse(`Ask a question of up to ${MAX_QUESTION.toLocaleString("en-US")} characters.`, 400);

  let facts: Awaited<ReturnType<typeof factsFor>>;
  try {
    facts = await factsFor(page, new URLSearchParams(body.query));
  } catch (err) {
    console.error("[assistant] could not gather the page:", err);
    return refuse("Could not read this page's figures.", 500);
  }
  if (!facts.ok) return refuse(facts.error, 422);
  if (!turns) return Response.json({ facts: facts.facts }, { headers: NO_STORE });

  const stop = new AbortController();
  req.signal.addEventListener("abort", () => stop.abort(), { once: true });
  const answer = ask("claude", { system: explainPrompt(page), text: questionText(facts.facts, turns) }, stop.signal);
  const encoder = new TextEncoder();
  let wrote = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value: r, done } = await answer.next();
      if (done) return controller.close();
      const send = (o: object) => controller.enqueue(encoder.encode(`${JSON.stringify(o)}\n`));
      if (r.kind === "text") {
        wrote = true;
        return send({ text: r.text });
      }
      if (r.kind === "error") send({ error: r.message, signIn: r.problem === "signed-out" || undefined });
      else {
        // Without pieces along the way, the whole answer comes at the end.
        if (!wrote && r.text) send({ text: r.text });
        send({ done: true });
      }
      await answer.return(undefined);
      controller.close();
    },
    async cancel() {
      stop.abort();
      await answer.return(undefined);
    },
  });
  return new Response(stream, { headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" } });
}
