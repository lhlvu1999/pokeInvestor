/**
 * The small part of Markdown the assistant is asked to use: paragraphs, "- " bullets and **bold**. Anything else shows
 * as the plain text it is. Turned into data rather than HTML, so nothing in an answer can become markup.
 */

export type Span = { text: string; bold: boolean };
export type Block = { kind: "text"; spans: Span[] } | { kind: "list"; items: Span[][] };

export function spans(line: string): Span[] {
  return line
    .split(/(\*\*[^*]+\*\*)/)
    .filter((s) => s !== "")
    .map((s) => (s.length > 4 && s.startsWith("**") && s.endsWith("**") ? { text: s.slice(2, -2), bold: true } : { text: s, bold: false }));
}

export function answerBlocks(answer: string): Block[] {
  const out: Block[] = [];
  let paragraph: string[] = [];
  let items: Span[][] | null = null;
  const flush = () => {
    if (paragraph.length > 0) out.push({ kind: "text", spans: spans(paragraph.join(" ")) });
    paragraph = [];
    items = null;
  };
  for (const raw of answer.split("\n")) {
    const line = raw.trim();
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line);
    if (line === "") flush();
    else if (bullet) {
      if (!items) {
        flush();
        items = [];
        out.push({ kind: "list", items });
      }
      items.push(spans(bullet[1]));
    } else {
      if (items) flush();
      // A heading was not asked for; show its words in bold.
      const heading = /^#{1,6}\s+(.+)$/.exec(line);
      if (heading) {
        flush();
        out.push({ kind: "text", spans: [{ text: heading[1].replace(/\*\*/g, ""), bold: true }] });
      } else paragraph.push(line);
    }
  }
  flush();
  return out;
}
