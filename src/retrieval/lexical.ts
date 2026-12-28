import type { Chunk, RetrievedChunk } from "../types.ts";
import type { SearchFilter, VectorStore } from "../vectorstore/qdrant.ts";
import { buildBm25Index, searchBm25, type Bm25Index } from "./bm25.ts";

export type ChunkSource = Pick<VectorStore, "allChunks">;

export interface LexicalSearch {
  search(query: string, topK: number, filter?: SearchFilter): Promise<Array<RetrievedChunk>>;
}

interface LoadedIndex {
  chunks: Array<Chunk>;
  bm25: Bm25Index;
}

// Another process can ingest (the CLI does), so the copy in memory is only trusted for a while.
const MAX_AGE_MS = 60_000;

const matches = (chunk: Chunk, filter: SearchFilter | undefined): boolean =>
  (!filter?.sourceId || chunk.metadata.sourceId === filter.sourceId) &&
  (!filter?.sourcePath || chunk.metadata.sourcePath === filter.sourcePath);

export class LexicalIndex implements LexicalSearch {
  private loading?: Promise<LoadedIndex>;
  private loadedAt = 0;

  constructor(
    private readonly source: ChunkSource,
    private readonly now: () => number = Date.now,
  ) {}

  async search(query: string, topK: number, filter?: SearchFilter): Promise<Array<RetrievedChunk>> {
    const { chunks, bm25 } = await this.current();
    const found: Array<RetrievedChunk> = [];
    for (const { position, score } of searchBm25(bm25, query)) {
      if (found.length >= topK) break;
      const chunk = chunks[position];
      if (chunk && matches(chunk, filter)) found.push({ ...chunk, score });
    }
    return found;
  }

  private current(): Promise<LoadedIndex> {
    if (this.loading && this.now() - this.loadedAt < MAX_AGE_MS) return this.loading;
    this.loadedAt = this.now();
    this.loading = this.load();
    // A failed load must not be kept, or every later search would fail with it.
    this.loading.catch(() => {
      this.loading = undefined;
    });
    return this.loading;
  }

  private async load(): Promise<LoadedIndex> {
    const chunks = await this.source.allChunks();
    return { chunks, bm25: buildBm25Index(chunks.map((chunk) => chunk.text)) };
  }
}
