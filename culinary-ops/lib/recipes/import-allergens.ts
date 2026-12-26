import { parseAllergens } from "./allergens";

/**
 * Allergens named in a pasted "Allergens — …" line. "Milk. Check the wine label for sulfites." lists
 * milk; the advice is shown, not tagged. A sentence that says something is free of an allergen tags
 * nothing, so a paste can add a warning but never clear one.
 */
export function allergensIn(text: string): string[] {
  const found = text.split(/[.!?](?:\s|$)|[;\n]/).filter(sentence => !/\bfree\b|\bwithout\b|\bno\b|\bnone\b|\bnot\b|\bcheck\b|\bverify\b|\bconfirm\b|\bmay\b/i.test(sentence)).flatMap(sentence => {
    const phrases = sentence.replace(/^\s*(?:also\s+)?contains\s*:?\s*/i, "").split(/[,;:/()&+]|\band\b/i).map(part => part.trim()).filter(Boolean);
    return phrases.flatMap(phrase => parseAllergens(phrase).length ? [phrase] : phrase.split(/\s+/));
  });
  return parseAllergens(found.join(","));
}
