import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

const LIMIT = 6;

// Roadmap 3.8: ⌘K searches the catalog on the server instead of every page
// loading every recipe and ingredient. Every word must match (name, category or station).
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const tokens = query.trim().replace(/[’‘]/g, "'").split(/\s+/).filter(Boolean).slice(0, 6).map(token => token.slice(0, 60));
  if (!tokens.length) return NextResponse.json({ recipes: [], items: [] });
  const has = (field: string, token: string) => ({ [field]: { contains: token, mode: "insensitive" as const } });
  const [recipes, items] = await Promise.all([
    prisma.recipe.findMany({
      where: { AND: tokens.map(token => ({ OR: [has("name", token), has("category", token), has("station", token)] })) },
      select: { id: true, name: true, category: true, station: true }, orderBy: { name: "asc" }, take: LIMIT,
    }),
    prisma.item.findMany({
      where: { AND: tokens.map(token => has("name", token)) },
      select: { id: true, name: true, unit: true }, orderBy: { name: "asc" }, take: LIMIT,
    }),
  ]);
  return NextResponse.json({ recipes, items }, { headers: { "Cache-Control": "private, no-store" } });
}
