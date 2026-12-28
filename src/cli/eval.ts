import { mkdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { config } from "../config.ts";
import { loadDataset } from "../eval/dataset.ts";
import { evaluate, rankChanges, type EvalReport, type QuestionResult, type Retriever } from "../eval/evaluate.ts";
import { createRetrieveDeps } from "../retrieval/deps.ts";
import { retrieve } from "../retrieval/retrieve.ts";
import { SEARCH_STRATEGIES, parseSearchStrategy, stagesOf } from "../retrieval/strategy.ts";

const RUNS_DIR = "data/eval/runs";
const LOGGED_CUTOFFS = [1, 5, 10];

const { positionals, values } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    strategy: { type: "string", default: config.retrieval.strategy },
    "top-k": { type: "string", short: "k", default: "10" },
    label: { type: "string" },
    "pause-ms": { type: "string", default: "0" },
    misses: { type: "boolean", default: false },
  },
});
const datasetPath = positionals[0];
if (!datasetPath) {
  console.error(
    `usage: bun run eval <dataset.jsonl> [--strategy ${SEARCH_STRATEGIES.join(",")}] [--top-k 10] [--label name] [--pause-ms 0] [--misses]`,
  );
  process.exit(1);
}

const strategies = values.strategy.split(",").map((name) => parseSearchStrategy(name.trim()));
const topK = Number.parseInt(values["top-k"], 10);
const pauseMs = Number.parseInt(values["pause-ms"], 10);
const cutoffs = [...LOGGED_CUTOFFS.filter((k) => k < topK), topK];
const dataset = await loadDataset(datasetPath);
const deps = createRetrieveDeps(strategies);
await mkdir(RUNS_DIR, { recursive: true });

const reports: Array<EvalReport> = [];
for (const strategy of strategies) {
  const retriever: Retriever = async (question, limit) => {
    const result = await retrieve(question, deps, { strategy, topK: limit, failOnRerankError: true });
    return result.chunks;
  };
  const label = values.label ? `${values.label}-${strategy}` : strategy;
  const pause = stagesOf(strategy).rerank ? pauseMs : 0;
  const report = await evaluate(label, dataset, retriever, topK, { cutoffs, pauseMs: pause });
  // Saved one by one, so a quota that runs out in a later strategy doesn't lose the earlier ones.
  const runPath = `${RUNS_DIR}/${label}.json`;
  await Bun.write(runPath, JSON.stringify(report, null, 2));
  console.log(`saved ${runPath}`);
  reports.push(report);
}

const fixed = (value: number): string => value.toFixed(3);
const [baseline] = reports;

const row = (report: EvalReport): Record<string, string | number> => {
  const recalls = report.cutoffs.map(({ k, mean }) => [`recall@${k}`, fixed(mean.recall)]);
  const changes = rankChanges(baseline?.results ?? [], report.results);
  return {
    label: report.label,
    ...Object.fromEntries(recalls),
    [`precision@${topK}`]: fixed(report.mean.precision),
    mrr: fixed(report.mean.mrr),
    [`ndcg@${topK}`]: fixed(report.mean.ndcg),
    "ms/query": Math.round(report.meanMs),
    ...(reports.length > 1 ? { better: changes.better, worse: changes.worse } : {}),
  };
};

console.table(reports.map(row));
console.log(`${dataset.length} questions, one is worth ${(100 / dataset.length).toFixed(1)} points of recall`);
if (reports.length > 1) console.log(`better / worse: questions whose first relevant chunk moved up / down against ${baseline?.label}`);

const missed = (result: QuestionResult): boolean => result.firstRelevantRank === undefined;
for (const report of reports) {
  const misses = report.results.filter(missed);
  console.log(`${report.label}: ${misses.length} question(s) with no relevant chunk in the top ${topK}`);
  if (values.misses) {
    for (const miss of misses) console.log(`  ${miss.id}  ${miss.question}`);
  }
}
