<script setup lang="ts">
import { computed, ref } from "vue";
import { buildBm25Index, searchBm25 } from "../../../src/retrieval/bm25.ts";
import { reciprocalRankFusion, RRF_K } from "../../../src/retrieval/fusion.ts";

interface Passage {
  id: string;
  text: string;
}

interface Example {
  question: string;
  vectorOrder: Array<string>;
}

interface RankedColumn {
  name: string;
  ids: Array<string>;
}

const PASSAGES: Array<Passage> = [
  { id: "A", text: "Mold grows quickly once rice is stored above 14% moisture." },
  { id: "B", text: "Fungal damage in humid grain starts with a rise in carbon dioxide." },
  { id: "C", text: "Mylona measured CO₂ in irradiated oats with a gas chromatograph." },
  { id: "D", text: "Temperature cables inside the silo detect hot spots." },
  { id: "E", text: "The GAB model relates water activity to equilibrium moisture." },
];

// The browser has no embedding model, so these orders are written by hand as a plausible vector search.
const EXAMPLES: Array<Example> = [
  { question: "What did Mylona use to measure CO2?", vectorOrder: ["B", "C", "D", "A", "E"] },
  { question: "How does spoilage begin in wet cereal?", vectorOrder: ["B", "A", "D", "E", "C"] },
  { question: "What is the GAB model for?", vectorOrder: ["A", "E", "D", "B", "C"] },
];

const MAX_K = 100;
const index = buildBm25Index(PASSAGES.map((passage) => passage.text));

const selected = ref(0);
const fusionK = ref(RRF_K);

const example = computed(() => EXAMPLES[selected.value] ?? EXAMPLES[0]!);
const lexicalOrder = computed(() => searchBm25(index, example.value.question).map((hit) => PASSAGES[hit.position]!.id));

const fusedOrder = computed(() => {
  const rankings = [example.value.vectorOrder, lexicalOrder.value].map((ids) => ids.map((id) => ({ id })));
  return reciprocalRankFusion(rankings, fusionK.value).map(({ item }) => item.id);
});

const columns = computed<Array<RankedColumn>>(() => [
  { name: "Vector (by hand)", ids: example.value.vectorOrder },
  { name: "BM25", ids: lexicalOrder.value },
  { name: "Hybrid", ids: fusedOrder.value },
]);
</script>

<template>
  <div class="playground" translate="no">
    <div class="playground-controls">
      <label>
        Question
        <select v-model.number="selected">
          <option v-for="(item, position) in EXAMPLES" :key="item.question" :value="position">{{ item.question }}</option>
        </select>
      </label>
      <label>
        RRF k
        <input v-model.number="fusionK" type="range" min="1" :max="MAX_K" />
        <output>{{ fusionK }}</output>
      </label>
    </div>

    <ul class="passages">
      <li v-for="passage in PASSAGES" :key="passage.id"><strong>{{ passage.id }}</strong> {{ passage.text }}</li>
    </ul>

    <div class="columns">
      <div v-for="column in columns" :key="column.name">
        <div class="column-name">{{ column.name }}</div>
        <ol>
          <li v-for="id in column.ids" :key="id">{{ id }}</li>
        </ol>
        <div v-if="column.ids.length === 0" class="column-name">No word matches</div>
      </div>
    </div>

    <div class="playground-hint" translate="yes"><slot /></div>
  </div>
</template>

<style scoped>
.passages {
  margin: 0 0 16px;
  padding: 0;
  list-style: none;
  font-size: 14px;
}

.columns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.columns ol {
  margin: 4px 0 0;
  padding-left: 24px;
  font-weight: 600;
}

.column-name {
  font-size: 12px;
  color: var(--vp-c-text-2);
}
</style>
