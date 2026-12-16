import { mkdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createEmbedder } from "../embeddings/embedder.ts";
import { loadDataset } from "../eval/dataset.ts";
import { evaluate, type QuestionResult, type Retriever } from "../eval/evaluate.ts";
import { vectorSearch } from "../retrieval/search.ts";
import { createVectorStore } from "../vectorstore/qdrant.ts";

const RUNS_DIR = "data/eval/runs";

const { positionals, values } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    "top-k": { type: "string", short: "k", default: "10" },
    label: { type: "string", default: "vector" },
    misses: { type: "boolean", default: false },
  },
});
const datasetPath = positionals[0];
if (!datasetPath) {
  console.error("usage: bun run eval <dataset.jsonl> [--top-k 10] [--label vector] [--misses]");
  process.exit(1);
}

const deps = { embedder: createEmbedder(), store: createVectorStore() };
const retrieve: Retriever = async (question, topK) => {
  const result = await vectorSearch(question, deps, { topK });
  return result.chunks;
};

const dataset = await loadDataset(datasetPath);
const topK = Number.parseInt(values["top-k"], 10);
const report = await evaluate(values.label, dataset, retrieve, topK);

const fixed = (value: number): string => value.toFixed(3);
console.table([
  {
    label: report.label,
    questions: report.questions,
    [`recall@${topK}`]: fixed(report.mean.recall),
    [`precision@${topK}`]: fixed(report.mean.precision),
    mrr: fixed(report.mean.mrr),
    [`ndcg@${topK}`]: fixed(report.mean.ndcg),
    "ms/query": Math.round(report.meanMs),
  },
]);

const missed = (result: QuestionResult): boolean => result.firstRelevantRank === undefined;
const misses = report.results.filter(missed);
console.log(`${misses.length} question(s) with no relevant chunk in the top ${topK}`);
if (values.misses) {
  for (const miss of misses) console.log(`  ${miss.id}  ${miss.question}`);
}

await mkdir(RUNS_DIR, { recursive: true });
const runPath = `${RUNS_DIR}/${report.label}.json`;
await Bun.write(runPath, JSON.stringify(report, null, 2));
console.log(`saved ${runPath}`);
