export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: Array<Inline> }
  | { type: "em"; children: Array<Inline> }
  | { type: "link"; href: string; children: Array<Inline> }
  | { type: "cite"; n: number };

export type Block =
  | { type: "heading"; level: number; children: Array<Inline> }
  | { type: "paragraph"; children: Array<Inline> }
  | { type: "list"; ordered: boolean; items: Array<Array<Inline>> }
  | { type: "quote"; children: Array<Inline> }
  | { type: "code"; text: string };

const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|\*([^*\s][^*]*?)\*|_([^_\s][^_]*?)_|\[(\d+)\](?!\()|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
const FENCE = /^\s*```/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;

const pushText = (nodes: Array<Inline>, text: string): void => {
  if (text !== "") nodes.push({ type: "text", text });
};

const inlineFor = (match: RegExpExecArray): Inline => {
  const [, code, strong, strongAlt, em, emAlt, cite, linkText, href] = match;
  if (code !== undefined) return { type: "code", text: code };
  if (strong !== undefined || strongAlt !== undefined) return { type: "strong", children: parseInline(strong ?? strongAlt ?? "") };
  if (em !== undefined || emAlt !== undefined) return { type: "em", children: parseInline(em ?? emAlt ?? "") };
  if (cite !== undefined) return { type: "cite", n: Number(cite) };
  return { type: "link", href: href ?? "", children: parseInline(linkText ?? "") };
};

export const parseInline = (text: string): Array<Inline> => {
  const nodes: Array<Inline> = [];
  const pattern = new RegExp(INLINE);
  let last = 0;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    pushText(nodes, text.slice(last, match.index));
    nodes.push(inlineFor(match));
    last = match.index + match[0].length;
  }
  pushText(nodes, text.slice(last));
  return nodes;
};

const isBlockStart = (line: string): boolean =>
  FENCE.test(line) || HEADING.test(line) || BULLET.test(line) || NUMBERED.test(line) || QUOTE.test(line);

const takeWhile = (lines: Array<string>, start: number, keep: (line: string) => boolean): number => {
  let end = start;
  while (end < lines.length && keep(lines[end]!)) end++;
  return end;
};

const capture = (line: string, pattern: RegExp): string => line.match(pattern)?.[1] ?? "";

export const parseMarkdown = (markdown: string): Array<Block> => {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Array<Block> = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index]!;

    if (line.trim() === "") {
      index++;
      continue;
    }

    if (FENCE.test(line)) {
      const end = takeWhile(lines, index + 1, (next) => !FENCE.test(next));
      blocks.push({ type: "code", text: lines.slice(index + 1, end).join("\n") });
      index = end + 1;
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1]!.length, children: parseInline(heading[2]!) });
      index++;
      continue;
    }

    const listPattern = BULLET.test(line) ? BULLET : NUMBERED.test(line) ? NUMBERED : undefined;
    if (listPattern) {
      const end = takeWhile(lines, index, (next) => listPattern.test(next));
      const items = lines.slice(index, end).map((item) => parseInline(capture(item, listPattern)));
      blocks.push({ type: "list", ordered: listPattern === NUMBERED, items });
      index = end;
      continue;
    }

    if (QUOTE.test(line)) {
      const end = takeWhile(lines, index, (next) => QUOTE.test(next));
      const text = lines.slice(index, end).map((quoted) => capture(quoted, QUOTE)).join(" ");
      blocks.push({ type: "quote", children: parseInline(text) });
      index = end;
      continue;
    }

    const end = takeWhile(lines, index + 1, (next) => next.trim() !== "" && !isBlockStart(next));
    const text = lines.slice(index, end).map((part) => part.trim()).join(" ");
    blocks.push({ type: "paragraph", children: parseInline(text) });
    index = end;
  }

  return blocks;
};
