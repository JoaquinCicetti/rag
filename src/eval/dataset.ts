import type { Span } from "../types.ts";

export interface RelevantSpan extends Span {
  sourcePath: string;
}

export interface EvalQuestion {
  id: string;
  question: string;
  relevant: Array<RelevantSpan>;
}

const isSpan = (value: unknown): value is RelevantSpan => {
  const span = value as Partial<RelevantSpan> | null;
  return typeof span?.sourcePath === "string" && typeof span.start === "number" && typeof span.end === "number";
};

export const parseQuestion = (line: string): EvalQuestion => {
  const parsed = JSON.parse(line) as Partial<EvalQuestion>;
  if (typeof parsed.id !== "string") throw new Error("eval question needs an id");
  if (typeof parsed.question !== "string") throw new Error(`eval question ${parsed.id} needs a question`);
  if (!Array.isArray(parsed.relevant) || parsed.relevant.length === 0 || !parsed.relevant.every(isSpan)) {
    throw new Error(`eval question ${parsed.id} needs relevant spans`);
  }
  return { id: parsed.id, question: parsed.question, relevant: parsed.relevant };
};

export const parseDataset = (jsonl: string): Array<EvalQuestion> => {
  const lines = jsonl.split("\n").filter((line) => line.trim().length > 0);
  return lines.map(parseQuestion);
};

export const loadDataset = async (path: string): Promise<Array<EvalQuestion>> => {
  const jsonl = await Bun.file(path).text();
  return parseDataset(jsonl);
};

export const serializeDataset = (questions: Array<EvalQuestion>): string => {
  const lines = questions.map((question) => JSON.stringify(question));
  return `${lines.join("\n")}\n`;
};
