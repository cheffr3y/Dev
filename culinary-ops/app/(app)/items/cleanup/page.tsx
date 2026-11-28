import { redirect } from "next/navigation";

// Roadmap 3.10: ingredient cleanup now lives on the one Cleanup page. Old links and bookmarks land on the right section.
export default async function IngredientCleanupRedirect({ searchParams }: { searchParams: Promise<{ source?: string; done?: string }> }) {
  const { source, done } = await searchParams;
  const params = new URLSearchParams();
  if (source) params.set("source", source);
  if (done) params.set("merged", "1");
  redirect(`/cleanup${params.size ? `?${params}` : ""}#${source ? "compare" : "duplicates"}`);
}
