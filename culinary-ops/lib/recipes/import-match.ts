// Finds the catalog record a pasted ingredient means (roadmap 4.11). Only two results are trusted
// without asking: the exact same words, and a match a manager confirmed on an earlier import.
// Everything else is a guess that must be confirmed, because a wrong ingredient carries the wrong
// allergens and cost.

export type CatalogEntry = { ref: string; name: string }; // ref: "item:<id>" or "recipe:<id>"
export type Match = { ref: string; how: "remembered" | "exact" | "guess" };

const singular = (word: string) => word.length <= 3 ? word : word === "leaves" ? "leaf" : word.endsWith("ies") ? `${word.slice(0, -3)}y`
  : /(?:oes|ches|shes|sses|xes)$/.test(word) ? word.slice(0, -2) : /[^su]s$/.test(word) ? word.slice(0, -1) : word;

const words = (name: string) => name.normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase().split(/[^a-z0-9.%]+/)
  .map(word => singular(word.replace(/^\.+|\.+$/g, ""))).filter(Boolean);

/** Same words in any order: "Butter, Unsalted" and "unsalted butter" share a key. Also the key matches are remembered under. */
export const importKey = (name: string) => words(name).sort().join(" ").slice(0, 300);

// Words that describe how an ingredient is handled, not which one it is. They never make a match exact.
const HANDLING = new Set("a and of the or with for fresh freshly plain house large medium small whole cut grade drained chopped diced minced sliced grated melted cold warm good quality".split(" "));

type Entry = CatalogEntry & { key: string; words: Set<string>; head: string[] };
export type Matcher = { best(name: string): Match | null; ranked(name: string, limit?: number): string[] };

export function buildMatcher(catalog: CatalogEntry[], remembered: Map<string, string>): Matcher {
  const entries: Entry[] = catalog.map(entry => ({ ...entry, key: importKey(entry.name), words: new Set(words(entry.name).filter(word => !HANDLING.has(word))), head: words(entry.name.split(",")[0]).filter(word => !HANDLING.has(word)) }));
  const refs = new Set(entries.map(entry => entry.ref)), byKey = new Map<string, Entry[]>(), used = new Map<string, number>();
  for (const entry of entries) {
    byKey.set(entry.key, [...(byKey.get(entry.key) ?? []), entry]);
    for (const word of entry.words) used.set(word, (used.get(word) ?? 0) + 1);
  }
  // Rare words say more: "paprika" identifies an ingredient, "white" hardly does.
  const weight = (word: string) => Math.log(2 + entries.length / (1 + (used.get(word) ?? 0)));
  const total = (list: Iterable<string>) => [...list].reduce((sum, word) => sum + weight(word), 0);

  function scores(name: string) {
    const list = words(name).filter(word => !HANDLING.has(word)), asked = new Set(list);
    if (!list.length) return [];
    // English puts the thing itself last: lemon ZEST, dijon MUSTARD. Without it, "Lemon Juice" is a poor guess for zest.
    const noun = words(name.split(/,|\(/)[0]).filter(word => !HANDLING.has(word)).at(-1);
    return entries.flatMap(entry => {
      const shared = [...asked].filter(word => entry.words.has(word));
      if (!shared.length) return [];
      let score = 2 * total(shared) / (total(asked) + total(entry.words));
      if (noun && !entry.words.has(noun)) score *= 0.5;
      if (entry.head.length && entry.head.every(word => asked.has(word))) score += 0.15;
      return [{ ref: entry.ref, name: entry.name, score }];
    }).sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
  }
  return {
    best(name) {
      const key = importKey(name), saved = remembered.get(key), same = byKey.get(key) ?? [];
      if (saved && refs.has(saved)) return { ref: saved, how: "remembered" };
      if (same.length === 1) return { ref: same[0].ref, how: "exact" };
      if (same.length > 1) return { ref: same[0].ref, how: "guess" }; // duplicates in the catalog: the chef decides
      const [top] = scores(name);
      return top && top.score >= 0.5 ? { ref: top.ref, how: "guess" } : null;
    },
    ranked: (name, limit = 6) => scores(name).filter(entry => entry.score >= 0.2).slice(0, limit).map(entry => entry.ref),
  };
}
