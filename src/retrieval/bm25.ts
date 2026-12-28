// Pure on purpose, with no config or store: the docs run this same code in the browser.

export interface Bm25Params {
  // How fast repeating a word stops adding score.
  k1: number;
  // How much a long text is penalised: 0 ignores length, 1 applies it in full.
  b: number;
}

export interface Bm25Hit {
  position: number;
  score: number;
}

interface Posting {
  position: number;
  frequency: number;
}

export interface Bm25Index {
  postings: Map<string, Array<Posting>>;
  lengths: Array<number>;
  averageLength: number;
}

export const BM25_DEFAULTS: Bm25Params = { k1: 1.2, b: 0.75 };

const ACCENTS = /\p{M}/gu;
const WORDS = /[\p{L}\p{N}]+/gu;

// "Humedad", "húmeda" and "CO₂" are written in many ways: NFKD splits accents off and turns the subscript into a 2.
export const tokenize = (text: string): Array<string> => {
  const plain = text.normalize("NFKD").replace(ACCENTS, "").toLowerCase();
  return plain.match(WORDS) ?? [];
};

const frequenciesOf = (tokens: Array<string>): Map<string, number> => {
  const frequencies = new Map<string, number>();
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  return frequencies;
};

export const buildBm25Index = (texts: Array<string>): Bm25Index => {
  const postings = new Map<string, Array<Posting>>();
  const lengths: Array<number> = [];
  for (const [position, text] of texts.entries()) {
    const tokens = tokenize(text);
    lengths.push(tokens.length);
    for (const [token, frequency] of frequenciesOf(tokens)) {
      const known = postings.get(token);
      if (known) known.push({ position, frequency });
      else postings.set(token, [{ position, frequency }]);
    }
  }
  const total = lengths.reduce((sum, length) => sum + length, 0);
  return { postings, lengths, averageLength: lengths.length === 0 ? 0 : total / lengths.length };
};

// A word found in few texts says more than one found everywhere.
const inverseFrequency = (textCount: number, matching: number): number =>
  Math.log(1 + (textCount - matching + 0.5) / (matching + 0.5));

export const searchBm25 = (index: Bm25Index, query: string, params?: Bm25Params): Array<Bm25Hit> => {
  const { k1, b } = params ?? BM25_DEFAULTS;
  const scores = new Map<number, number>();
  for (const token of new Set(tokenize(query))) {
    const matches = index.postings.get(token) ?? [];
    const weight = inverseFrequency(index.lengths.length, matches.length);
    for (const { position, frequency } of matches) {
      const relativeLength = (index.lengths[position] ?? 0) / index.averageLength;
      const saturated = (frequency * (k1 + 1)) / (frequency + k1 * (1 - b + b * relativeLength));
      scores.set(position, (scores.get(position) ?? 0) + weight * saturated);
    }
  }
  const hits = [...scores].map(([position, score]) => ({ position, score }));
  return hits.sort((left, right) => right.score - left.score || left.position - right.position);
};
