import type { ChatMessage, LLM } from "../generation/llm.ts";
import { sha256 } from "../ingest/ids.ts";
import type { Chunk } from "../types.ts";
import type { EvalQuestion } from "./dataset.ts";

const MIN_PASSAGE_CHARS = 400;

const SYSTEM_PROMPT = `You write evaluation questions for a document search engine.
Given a passage, write one question that a person who has never seen it would ask and that the passage answers.
Rules:
- The question must stand alone: never mention "the passage", "the text", "the study" or "the authors".
- Name the specific subject (material, model, variable) so only this passage answers it.
- Use your own words instead of copying phrases from the passage.
- Write in the language of the passage.
- If the passage is a reference list, a table of numbers, boilerplate or states no answerable fact, the question is null.
Reply with JSON only: {"question": "..."} or {"question": null}.`;

interface GeneratedQuestion {
  question: string | null;
}

export interface GenerateOptions {
  count: number;
  seed: string;
  log?: (message: string) => void;
}

export const sampleChunks = (chunks: Array<Chunk>, seed: string): Array<Chunk> => {
  const longEnough = chunks.filter((chunk) => chunk.text.length >= MIN_PASSAGE_CHARS);
  const keyed = longEnough.map((chunk) => ({ chunk, key: sha256(`${seed}:${chunk.id}`) }));
  keyed.sort((left, right) => left.key.localeCompare(right.key));
  return keyed.map((entry) => entry.chunk);
};

export const parseGenerated = (text: string): string | undefined => {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return undefined;
  try {
    const parsed = JSON.parse(json) as GeneratedQuestion;
    const question = typeof parsed.question === "string" ? parsed.question.trim() : "";
    const isEmpty = question.length === 0 || question.toLowerCase() === "null";
    return isEmpty ? undefined : question;
  } catch {
    return undefined;
  }
};

const questionFor = async (chunk: Chunk, llm: LLM): Promise<string | undefined> => {
  const messages: Array<ChatMessage> = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `Passage:\n${chunk.text}` },
  ];
  const result = await llm.chat(messages, { think: false });
  return parseGenerated(result.text);
};

export const generateQuestions = async (
  chunks: Array<Chunk>,
  llm: LLM,
  options: GenerateOptions,
): Promise<Array<EvalQuestion>> => {
  const questions: Array<EvalQuestion> = [];
  for (const chunk of sampleChunks(chunks, options.seed)) {
    if (questions.length >= options.count) break;
    const question = await questionFor(chunk, llm);
    if (!question) continue;
    const { sourcePath, start, end } = chunk.metadata;
    questions.push({ id: chunk.id.slice(0, 8), question, relevant: [{ sourcePath, start, end }] });
    options.log?.(`${questions.length}/${options.count} ${question}`);
  }
  return questions;
};
