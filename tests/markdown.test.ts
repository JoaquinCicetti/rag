import { describe, expect, test } from "bun:test";
import { parseInline, parseMarkdown } from "../src/ui/markdown.ts";

describe("parseInline", () => {
  test("reads citations, code, bold, italics and links", () => {
    expect(parseInline("RAG **retrieves** `chunks` *first* [1] and [docs](https://example.org/a).")).toEqual([
      { type: "text", text: "RAG " },
      { type: "strong", children: [{ type: "text", text: "retrieves" }] },
      { type: "text", text: " " },
      { type: "code", text: "chunks" },
      { type: "text", text: " " },
      { type: "em", children: [{ type: "text", text: "first" }] },
      { type: "text", text: " " },
      { type: "cite", n: 1 },
      { type: "text", text: " and " },
      { type: "link", href: "https://example.org/a", children: [{ type: "text", text: "docs" }] },
      { type: "text", text: "." },
    ]);
  });

  test("leaves links that are not http or https as text", () => {
    expect(parseInline("[x](javascript:alert(1))")).toEqual([{ type: "text", text: "[x](javascript:alert(1))" }]);
  });

  test("keeps html as plain text", () => {
    expect(parseInline("<img src=x onerror=alert(1)>")).toEqual([{ type: "text", text: "<img src=x onerror=alert(1)>" }]);
  });
});

describe("parseMarkdown", () => {
  test("splits headings, paragraphs, lists, quotes and code", () => {
    const markdown = ["## Answer", "", "First line", "same paragraph [2].", "- one", "- two", "1. first", "> quoted", "```", "const x = 1;", "```"].join("\n");
    expect(parseMarkdown(markdown)).toEqual([
      { type: "heading", level: 2, children: [{ type: "text", text: "Answer" }] },
      { type: "paragraph", children: [{ type: "text", text: "First line same paragraph " }, { type: "cite", n: 2 }, { type: "text", text: "." }] },
      { type: "list", ordered: false, items: [[{ type: "text", text: "one" }], [{ type: "text", text: "two" }]] },
      { type: "list", ordered: true, items: [[{ type: "text", text: "first" }]] },
      { type: "quote", children: [{ type: "text", text: "quoted" }] },
      { type: "code", text: "const x = 1;" },
    ]);
  });

  test("an unclosed code fence runs to the end", () => {
    expect(parseMarkdown("```\nopen")).toEqual([{ type: "code", text: "open" }]);
  });
});
