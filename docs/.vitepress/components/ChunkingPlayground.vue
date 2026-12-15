<script setup lang="ts">
import { computed, ref } from "vue";
import { fixedSizeSpans } from "../../../src/ingest/chunkers/fixed.ts";
import { headingSpans } from "../../../src/ingest/chunkers/heading.ts";
import { paragraphSpans } from "../../../src/ingest/chunkers/paragraph.ts";
import type { Span } from "../../../src/types.ts";

type Strategy = "fixed" | "paragraph" | "heading";

interface Segment {
  text: string;
  chunks: Array<number>;
}

interface Chunking {
  spans: Array<Span>;
  error?: string;
}

const SAMPLE = `# Grain storage

Stored grain is still alive. It breathes, burns dry matter and gives off carbon dioxide, water and heat.

## Moisture

Equilibrium moisture depends on the temperature and on the relative humidity of the air between the kernels. The curve that relates both is called a sorption isotherm.

Above a water activity of 0.70 moulds start to grow. That is why grain is dried before it is stored.

## Monitoring

A sustained rise in CO2 inside the silo is the earliest sign of spoilage. It shows up before the temperature rises, because grain conducts heat poorly.

Sensors go at the top of the silo, where the gas builds up.`;

const STRATEGIES: Record<Strategy, (text: string, options: { size: number; overlap: number }) => Array<Span>> = {
  fixed: fixedSizeSpans,
  paragraph: paragraphSpans,
  heading: headingSpans,
};

const text = ref(SAMPLE);
const strategy = ref<Strategy>("fixed");
const size = ref(300);
const overlap = ref(60);

const chunking = computed<Chunking>(() => {
  try {
    const split = STRATEGIES[strategy.value];
    return { spans: split(text.value, { size: size.value, overlap: overlap.value }) };
  } catch (error) {
    return { spans: [], error: (error as Error).message };
  }
});

const segments = computed<Array<Segment>>(() => {
  const spans = chunking.value.spans;
  const edges = new Set<number>([0, text.value.length]);
  for (const span of spans) {
    edges.add(span.start);
    edges.add(span.end);
  }
  const cuts = [...edges].sort((left, right) => left - right);

  const result: Array<Segment> = [];
  for (let index = 0; index < cuts.length - 1; index++) {
    const start = cuts[index]!;
    const end = cuts[index + 1]!;
    const chunks: Array<number> = [];
    for (const [chunkIndex, span] of spans.entries()) {
      if (span.start <= start && span.end >= end) chunks.push(chunkIndex);
    }
    result.push({ text: text.value.slice(start, end), chunks });
  }
  return result;
});

const classFor = (segment: Segment): string => {
  if (segment.chunks.length === 0) return "gap";
  if (segment.chunks.length > 1) return "overlap";
  return segment.chunks[0]! % 2 === 0 ? "even" : "odd";
};

const stats = computed(() => {
  const lengths = chunking.value.spans.map((span) => span.end - span.start);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const average = lengths.length > 0 ? Math.round(total / lengths.length) : 0;
  return [
    { name: "chunks", value: lengths.length },
    { name: "avg", value: average },
    { name: "min", value: lengths.length > 0 ? Math.min(...lengths) : 0 },
    { name: "max", value: lengths.length > 0 ? Math.max(...lengths) : 0 },
  ];
});
</script>

<template>
  <div class="playground" translate="no">
    <div class="playground-controls">
      <label>
        Strategy
        <select v-model="strategy">
          <option value="fixed">fixed</option>
          <option value="paragraph">paragraph</option>
          <option value="heading">heading</option>
        </select>
      </label>
      <label>
        Size
        <input v-model.number="size" type="range" min="100" max="800" step="20" />
        <output>{{ size }}</output>
      </label>
      <label>
        Overlap
        <input v-model.number="overlap" type="range" min="0" max="200" step="10" />
        <output>{{ overlap }}</output>
      </label>
    </div>

    <p v-if="chunking.error" class="error">{{ chunking.error }}</p>
    <pre v-else class="chunked"><span
      v-for="(segment, index) in segments"
      :key="index"
      :class="classFor(segment)"
      :title="segment.chunks.map((chunk) => `chunk ${chunk}`).join(' + ')"
    >{{ segment.text }}</span></pre>

    <dl class="playground-stats">
      <div v-for="stat in stats" :key="stat.name" class="playground-stat">
        <dt>{{ stat.name }}</dt>
        <dd>{{ stat.value }}</dd>
      </div>
    </dl>

    <details class="source">
      <summary>Edit the text</summary>
      <textarea v-model="text" rows="10" spellcheck="false" />
    </details>

    <div class="playground-hint" translate="yes"><slot /></div>
  </div>
</template>

<style scoped>
.chunked {
  margin: 0;
  padding: 14px 16px;
  border-radius: 8px;
  background: var(--vp-c-bg);
  font-family: var(--vp-font-family-base);
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.even {
  background: var(--vp-c-brand-soft);
}

.odd {
  background: var(--vp-c-warning-soft);
}

.overlap {
  background: var(--vp-c-danger-soft);
  text-decoration: underline dotted;
}

.error {
  color: var(--vp-c-danger-1);
}

.source {
  margin-top: 16px;
  font-size: 14px;
}

.source textarea {
  width: 100%;
  margin-top: 8px;
  padding: 10px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
}
</style>
