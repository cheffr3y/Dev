import { allergenReview } from "./costing";
import { tagSources, type ByproductUse } from "./byproducts";

export type LabelReviewNode = {
  items: Array<{ key: string; allergenReviewedAt?: Date | string | null }>;
  components: Array<{ childId: string }>;
  byproductUses: ByproductUse[] | undefined;
};
export type LabelReviewGaps = { unreviewed: number; overdue: number };

/**
 * Roadmap 3.3: how many ingredient labels in a recipe tree (sub-recipes included)
 * were never checked or are overdue for review. Items whose review date is
 * `undefined` (frozen historical snapshots) are unknown and not counted.
 */
export function labelReviewGaps(rootId: string, byId: Map<string, LabelReviewNode>, now = new Date()): LabelReviewGaps {
  const unreviewed = new Set<string>(), overdue = new Set<string>(), seen = new Set<string>();
  const queue = [rootId];
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = byId.get(id);
    if (!node) continue;
    for (const item of node.items) {
      if (item.allergenReviewedAt === undefined) continue;
      const review = allergenReview(item.allergenReviewedAt == null ? null : new Date(item.allergenReviewedAt), now);
      if (review.unreviewed) unreviewed.add(item.key);
      else if (review.stale) overdue.add(item.key);
    }
    queue.push(...tagSources(node));
  }
  return { unreviewed: unreviewed.size, overdue: overdue.size };
}

/** Short print-safe sentence, or null when every known label is current. */
export function labelReviewText(gaps: LabelReviewGaps | undefined): string | null {
  if (!gaps || gaps.unreviewed + gaps.overdue === 0) return null;
  const parts = [gaps.unreviewed && `${gaps.unreviewed} ingredient label${gaps.unreviewed === 1 ? "" : "s"} not checked`, gaps.overdue && `${gaps.overdue} overdue for review`].filter(Boolean);
  return `${parts.join(", ")} — verify before serving`;
}
