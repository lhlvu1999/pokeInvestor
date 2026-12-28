import { describe, expect, it } from "vitest";
import { answerBlocks, spans } from "./answer_text";

const plain = (text: string) => [{ text, bold: false }];

describe("answer text", () => {
  it("splits paragraphs, bullets and bold", () => {
    expect(answerBlocks("The **main** point\ngoes on.\n\n- one\n- **two**\nAfter.")).toEqual([
      { kind: "text", spans: [{ text: "The ", bold: false }, { text: "main", bold: true }, { text: " point goes on.", bold: false }] },
      { kind: "list", items: [plain("one"), [{ text: "two", bold: true }]] },
      { kind: "text", spans: plain("After.") },
    ]);
  });
  it("keeps bullets apart from a paragraph with no blank line between", () => {
    expect(answerBlocks("Two things:\n1. a\n2) b").map((b) => b.kind)).toEqual(["text", "list"]);
  });
  it("leaves half-written and unsupported marks as text while an answer is arriving", () => {
    expect(spans("so **far")).toEqual(plain("so **far"));
    expect(answerBlocks("<img src=x onerror=alert(1)> [a](javascript:1)")).toEqual([{ kind: "text", spans: plain("<img src=x onerror=alert(1)> [a](javascript:1)") }]);
    expect(answerBlocks("-5% is a fall")).toEqual([{ kind: "text", spans: plain("-5% is a fall") }]);
    expect(answerBlocks("")).toEqual([]);
  });
  it("shows a heading as bold text", () => {
    expect(answerBlocks("## **Risk**\nHigh.")).toEqual([
      { kind: "text", spans: [{ text: "Risk", bold: true }] },
      { kind: "text", spans: plain("High.") },
    ]);
  });
});
