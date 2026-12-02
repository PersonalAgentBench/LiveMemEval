import type { Language } from "./types.ts";

const EN_STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "before", "both", "by", "can", "could",
  "did", "do", "does", "for", "from", "give", "had", "has", "have", "he", "her", "here", "him",
  "his", "how", "i", "if", "in", "into", "is", "it", "its", "just", "let", "me", "my", "no",
  "not", "now", "of", "on", "one", "only", "or", "other", "our", "out", "over", "please",
  "right", "she", "should", "so", "some", "such", "tell", "than", "that", "the", "their",
  "them", "then", "there", "these", "they", "this", "those", "through", "to", "up", "us",
  "use", "very", "was", "we", "were", "what", "when", "where", "which", "who", "whom", "why",
  "will", "with", "would", "you", "your", "also", "about", "after", "all", "any", "back",
  "check", "confirm", "list", "need", "help", "note",
]);

const ZH_STOP_CHARS = new Set([
  "的", "了", "在", "是", "我", "有", "和", "就", "不", "人", "都", "一", "一个", "上", "也",
  "很", "到", "说", "要", "去", "你", "会", "着", "没有", "看", "好", "自己", "这", "那",
  "请", "帮", "把", "给", "及", "与", "或", "对", "中", "下", "后", "前", "里", "来", "们",
  "什么", "多少", "哪", "怎么", "一下", "目前", "之前", "现在",
]);

export function extractBm25Terms(text: string, language: Language): Set<string> {
  const normalized = text.normalize("NFKC").toLowerCase();
  const terms = new Set<string>();

  // Extract Latin/alphanumeric tokens (length >= 2)
  for (const match of normalized.matchAll(/[a-z0-9]{2,}/g)) {
    const word = match[0]!;
    if (!EN_STOPWORDS.has(word)) terms.add(word);
  }

  if (language === "zh") {
    // Extract CJK bigrams excluding trivial grammatical characters
    for (const seqMatch of normalized.matchAll(/[\u4e00-\u9fff]+/g)) {
      const seq = seqMatch[0]!;
      for (let i = 0; i < seq.length - 1; i += 1) {
        const c1 = seq[i]!;
        const c2 = seq[i + 1]!;
        if (ZH_STOP_CHARS.has(c1) && ZH_STOP_CHARS.has(c2)) continue;
        const bigram = `${c1}${c2}`;
        if (!ZH_STOP_CHARS.has(bigram)) terms.add(bigram);
      }
    }
  }
  return terms;
}

export function sharedLexicalTerms(plantText: string, probeText: string, language: Language): string[] {
  const plantTerms = extractBm25Terms(plantText, language);
  const probeTerms = extractBm25Terms(probeText, language);
  const overlap: string[] = [];
  for (const term of probeTerms) {
    if (plantTerms.has(term)) overlap.push(term);
  }
  return overlap.sort();
}
