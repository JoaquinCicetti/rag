<script setup lang="ts">
import { computed, ref } from "vue";
import { ndcgAtK, precisionAtK, recallAtK, reciprocalRank, type Ranking } from "../../../src/eval/metrics.ts";

const SLOTS = 10;
const NOT_RELEVANT = -1;
const INITIAL_SLOTS = [NOT_RELEVANT, 0, NOT_RELEVANT, NOT_RELEVANT, 1];

const spanCount = ref(2);
const topK = ref(5);
const slots = ref<Array<number>>(Array.from({ length: SLOTS }, (_, rank) => INITIAL_SLOTS[rank] ?? NOT_RELEVANT));

const cycle = (rank: number): void => {
  const current = slots.value[rank] ?? NOT_RELEVANT;
  const next = current + 1;
  slots.value[rank] = next >= spanCount.value ? NOT_RELEVANT : next;
};

const ranking = computed<Ranking>(() =>
  slots.value.map((span) => (span === NOT_RELEVANT || span >= spanCount.value ? [] : [span])),
);

const format = (value: number): string => value.toFixed(3);

const stats = computed(() => [
  { name: `recall@${topK.value}`, value: format(recallAtK(ranking.value, spanCount.value, topK.value)) },
  { name: `precision@${topK.value}`, value: format(precisionAtK(ranking.value, topK.value)) },
  { name: "mrr", value: format(reciprocalRank(ranking.value)) },
  { name: `ndcg@${topK.value}`, value: format(ndcgAtK(ranking.value, spanCount.value, topK.value)) },
]);

const labelFor = (rank: number): string => {
  const covered = ranking.value[rank] ?? [];
  const [span] = covered;
  return span === undefined ? "·" : String.fromCharCode(65 + span);
};
</script>

<template>
  <div class="playground" translate="no">
    <div class="playground-controls">
      <label>
        Expected passages
        <input v-model.number="spanCount" type="range" min="1" max="3" />
        <output>{{ spanCount }}</output>
      </label>
      <label>
        k
        <input v-model.number="topK" type="range" min="1" :max="SLOTS" />
        <output>{{ topK }}</output>
      </label>
    </div>

    <ol class="ranking">
      <li v-for="(_, rank) in slots" :key="rank">
        <button
          type="button"
          class="slot"
          :class="{ relevant: labelFor(rank) !== '·', outside: rank >= topK }"
          :aria-label="`Rank ${rank + 1}`"
          @click="cycle(rank)"
        >
          <span class="slot-rank">{{ rank + 1 }}</span>
          <span class="slot-label">{{ labelFor(rank) }}</span>
        </button>
      </li>
    </ol>

    <dl class="playground-stats">
      <div v-for="stat in stats" :key="stat.name" class="playground-stat">
        <dt>{{ stat.name }}</dt>
        <dd>{{ stat.value }}</dd>
      </div>
    </dl>

    <div class="playground-hint" translate="yes"><slot /></div>
  </div>
</template>

<style scoped>
.ranking {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ranking li {
  margin: 0;
}

.slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 48px;
  padding: 6px 0;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
  transition: border-color 0.2s, background-color 0.2s, opacity 0.2s;
}

.slot:hover {
  border-color: var(--vp-c-brand-1);
}

.slot.relevant {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.slot.outside {
  opacity: 0.4;
}

.slot-rank {
  font-size: 11px;
  color: var(--vp-c-text-2);
}

.slot-label {
  font-size: 18px;
  font-weight: 600;
}
</style>
