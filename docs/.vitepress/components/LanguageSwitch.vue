<script setup lang="ts">
import { onContentUpdated } from "vitepress";
import { onMounted, ref } from "vue";
import { canTranslateTo, isReady, isSupported, SOURCE_LANGUAGE, translatePage } from "../theme/translator.ts";

const STORAGE_KEY = "docs-language";
const OFFERED = [SOURCE_LANGUAGE, "es", "pt", "fr", "de", "it"];

const languages = ref<Array<string>>([]);
const selected = ref(SOURCE_LANGUAGE);
const busy = ref(false);

const nameOf = (language: string): string => {
  const names = new Intl.DisplayNames([language], { type: "language" });
  return names.of(language) ?? language;
};

const apply = async (): Promise<void> => {
  busy.value = true;
  try {
    await translatePage(selected.value);
  } catch {
    selected.value = SOURCE_LANGUAGE;
    await translatePage(SOURCE_LANGUAGE);
  } finally {
    busy.value = false;
  }
};

const choose = async (): Promise<void> => {
  localStorage.setItem(STORAGE_KEY, selected.value);
  await apply();
};

const offeredLanguages = async (browserLanguage: string): Promise<Array<string>> => {
  const candidates = new Set([...OFFERED, browserLanguage]);
  const offered: Array<string> = [SOURCE_LANGUAGE];
  for (const language of candidates) {
    if (language === SOURCE_LANGUAGE) continue;
    const translatable = await canTranslateTo(language);
    if (translatable) offered.push(language);
  }
  return offered;
};

onMounted(async () => {
  if (!isSupported()) return;
  const [browserLanguage = SOURCE_LANGUAGE] = navigator.language.split("-");
  languages.value = await offeredLanguages(browserLanguage);

  const saved = localStorage.getItem(STORAGE_KEY);
  const preferred = saved ?? browserLanguage;
  if (preferred === SOURCE_LANGUAGE || !languages.value.includes(preferred)) return;
  const ready = await isReady(preferred);
  if (!ready) return;
  selected.value = preferred;
  await apply();
});

onContentUpdated(() => {
  if (selected.value !== SOURCE_LANGUAGE) void apply();
});
</script>

<template>
  <label v-if="languages.length > 1" class="language-switch" translate="no">
    <span class="visually-hidden">Language</span>
    <select v-model="selected" :class="{ busy }" @change="choose">
      <option v-for="language in languages" :key="language" :value="language">{{ nameOf(language) }}</option>
    </select>
  </label>
</template>

<style scoped>
.language-switch {
  display: flex;
  align-items: center;
  margin-left: 12px;
}

.language-switch select {
  padding: 4px 8px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  background: var(--vp-c-bg);
  font-size: 13px;
  color: var(--vp-c-text-1);
  text-transform: capitalize;
  cursor: pointer;
  transition: opacity 0.2s;
}

.language-switch select.busy {
  opacity: 0.5;
}
</style>
