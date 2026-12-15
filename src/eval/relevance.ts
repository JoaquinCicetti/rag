import type { ChunkMetadata } from "../types.ts";
import type { RelevantSpan } from "./dataset.ts";
import type { CoveredSpans, Ranking } from "./metrics.ts";

const MIN_COVERAGE = 0.5;

type ChunkLocation = Pick<ChunkMetadata, "sourcePath" | "start" | "end">;

export const covers = (chunk: ChunkLocation, span: RelevantSpan): boolean => {
  if (chunk.sourcePath !== span.sourcePath) return false;
  const overlapStart = Math.max(chunk.start, span.start);
  const overlapEnd = Math.min(chunk.end, span.end);
  const overlap = overlapEnd - overlapStart;
  const shorter = Math.min(chunk.end - chunk.start, span.end - span.start);
  return overlap >= shorter * MIN_COVERAGE;
};

const coveredBy = (chunk: ChunkLocation, spans: Array<RelevantSpan>): CoveredSpans => {
  const covered: CoveredSpans = [];
  for (const [index, span] of spans.entries()) {
    if (covers(chunk, span)) covered.push(index);
  }
  return covered;
};

export const rankingFor = (chunks: Array<ChunkLocation>, spans: Array<RelevantSpan>): Ranking =>
  chunks.map((chunk) => coveredBy(chunk, spans));
