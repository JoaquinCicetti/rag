import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { config } from "../config.ts";
import { serializeDataset } from "../eval/dataset.ts";
import { generateQuestions } from "../eval/generate.ts";
import { createLLM } from "../generation/models.ts";
import { chunkDocument } from "../ingest/chunk.ts";
import { loadDocuments } from "../ingest/loaders.ts";
import type { Chunk } from "../types.ts";

const { positionals, values } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    count: { type: "string", default: "40" },
    seed: { type: "string", default: "1" },
    out: { type: "string", default: "data/eval/questions.jsonl" },
  },
});
const path = positionals[0];
if (!path) {
  console.error("usage: bun run eval:generate <file-or-directory> [--count 40] [--seed 1] [--out data/eval/questions.jsonl]");
  process.exit(1);
}

const documents = await loadDocuments(path);
const chunks: Array<Chunk> = [];
for (const doc of documents) {
  const options = { ...config.chunking, strategy: "paragraph" as const };
  const chunked = await chunkDocument(doc, options);
  chunks.push(...chunked.chunks);
}
console.log(`${documents.length} document(s), ${chunks.length} candidate passage(s)\n`);

const count = Number.parseInt(values.count, 10);
const questions = await generateQuestions(chunks, createLLM(), { count, seed: values.seed, log: console.log });

await mkdir(dirname(values.out), { recursive: true });
await Bun.write(values.out, serializeDataset(questions));
console.log(`\nwrote ${questions.length} question(s) to ${values.out}`);
