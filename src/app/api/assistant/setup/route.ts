import { MAX_QUESTION } from "@/lib/calc/assistant";
import { assistantAvailable } from "@/lib/server/assistant";
import { setupFor } from "@/lib/server/assistant_page";
import { refuseCrossSite } from "@/lib/server/auth";

/**
 * POST /api/assistant/setup: turn a sentence into a filled-in simulator or comparison.
 *
 * Body: { page: "simulate" | "compare", text }. Answers { href, read, leftOut } or { error, signIn? }. It only
 * works out an address; opening it is up to the browser, and nothing is saved.
 */
const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const refuse = (error: string, status: number, signIn?: boolean) => Response.json({ error, signIn }, { status, headers: NO_STORE });
  if (!assistantAvailable()) return refuse("The assistant is not available on this computer.", 404);

  let body: { page?: unknown; text?: unknown };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return refuse("Invalid request.", 400);
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if ((body.page !== "simulate" && body.page !== "compare") || text === "") return refuse("Invalid request.", 400);
  if (text.length > MAX_QUESTION) return refuse(`Keep it under ${MAX_QUESTION.toLocaleString("en-US")} characters.`, 400);

  try {
    const r = await setupFor("claude", body.page, text, req.signal);
    return r.ok ? Response.json({ href: r.href, read: r.read, leftOut: r.leftOut }, { headers: NO_STORE }) : refuse(r.error, 422, r.setupNeeded || undefined);
  } catch (err) {
    console.error("[assistant] set up failed:", err);
    return refuse("Could not work that out. Try again.", 500);
  }
}
