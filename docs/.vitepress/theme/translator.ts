export const SOURCE_LANGUAGE = "en";

type Availability = "unavailable" | "downloadable" | "downloading" | "available";

interface LanguagePair {
  sourceLanguage: string;
  targetLanguage: string;
}

interface BrowserTranslator {
  translate(text: string): Promise<string>;
}

interface TranslatorFactory {
  availability(pair: LanguagePair): Promise<Availability>;
  create(pair: LanguagePair): Promise<BrowserTranslator>;
}

interface TranslatorHost {
  Translator?: TranslatorFactory;
}

const TRANSLATED_AREAS = ".VPContent, .VPSidebar, .VPLocalNav";
const SKIPPED_TAGS = "pre, code, kbd, script, style, textarea, select";
const HAS_LETTERS = /\p{L}{2}/u;
const EDGE_SPACE = /^(\s*)[\s\S]*?(\s*)$/;

const translators = new Map<string, Promise<BrowserTranslator>>();
const translations = new Map<string, string>();
const originals = new Map<Text, string>();
let currentRun = 0;

const factory = (): TranslatorFactory | undefined => (globalThis as TranslatorHost).Translator;

const pairFor = (targetLanguage: string): LanguagePair => ({ sourceLanguage: SOURCE_LANGUAGE, targetLanguage });

export const isSupported = (): boolean => factory() !== undefined;

export const isReady = async (language: string): Promise<boolean> => {
  const availability = await factory()?.availability(pairFor(language));
  return availability === "available";
};

export const canTranslateTo = async (language: string): Promise<boolean> => {
  const availability = await factory()?.availability(pairFor(language));
  return availability !== undefined && availability !== "unavailable";
};

const translatorFor = (language: string): Promise<BrowserTranslator> => {
  const known = translators.get(language);
  if (known) return known;
  const browser = factory();
  if (!browser) throw new Error("this browser has no Translator API");
  const created = browser.create(pairFor(language));
  translators.set(language, created);
  created.catch(() => translators.delete(language));
  return created;
};

const isTranslatable = (node: Text): boolean => {
  const parent = node.parentElement;
  if (!parent || !HAS_LETTERS.test(node.data)) return false;
  if (parent.closest(SKIPPED_TAGS)) return false;
  const marked = parent.closest("[translate]");
  return marked?.getAttribute("translate") !== "no";
};

const textNodes = (): Array<Text> => {
  const nodes: Array<Text> = [];
  for (const area of document.querySelectorAll(TRANSLATED_AREAS)) {
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (isTranslatable(node)) nodes.push(node);
    }
  }
  return nodes;
};

const translateText = async (text: string, language: string, translator: BrowserTranslator): Promise<string> => {
  const key = `${language}\n${text}`;
  const known = translations.get(key);
  if (known !== undefined) return known;
  const edges = text.match(EDGE_SPACE);
  const translated = await translator.translate(text.trim());
  const padded = `${edges?.[1] ?? ""}${translated}${edges?.[2] ?? ""}`;
  translations.set(key, padded);
  return padded;
};

export const restorePage = (): void => {
  currentRun++;
  for (const [node, original] of originals) {
    if (node.isConnected) node.data = original;
  }
  originals.clear();
  document.documentElement.lang = SOURCE_LANGUAGE;
};

export const translatePage = async (language: string): Promise<void> => {
  restorePage();
  if (language === SOURCE_LANGUAGE) return;

  const run = currentRun;
  const translator = await translatorFor(language);
  document.documentElement.lang = language;
  for (const node of textNodes()) {
    const original = node.data;
    const translated = await translateText(original, language, translator);
    if (run !== currentRun) return;
    if (!node.isConnected || node.data !== original) continue;
    originals.set(node, original);
    node.data = translated;
  }
};
