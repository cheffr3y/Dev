import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { loadRetiredRecords, retiredRecordsCsv } from "@/lib/cleanup/retired-records";

// Roadmap 3.6: download the retired Inventory and Order Guide rows before clearing them. Admin only.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (user.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const csv = retiredRecordsCsv(await loadRetiredRecords(prisma));
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="old-inventory-and-order-guides-${day}.csv"`,
    "Cache-Control": "private, no-store",
  } });
}
