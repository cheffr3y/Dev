import { revalidatePath } from "next/cache";
import { validRequestOrigin } from "@/lib/auth/request-origin";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { saveDishChange } from "@/lib/menus/custom-menu-dish-data";

// One dish at a time, as the chef leaves its row. A plain request rather than a form action, so
// rows save side by side and a save already sent still finishes if the page is closed.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; dishId: string }> }) {
  // getCurrentUser reads the current role from the database.
  const user = await getCurrentUser();
  if (!user) return Response.json({ ok: false, error: "Sign in again, then retry." }, { status: 401 });
  if (user.role === "STAFF") return Response.json({ ok: false, error: "Manager access is required to edit." }, { status: 403 });
  if (!validRequestOrigin(request)) return Response.json({ ok: false, error: "Invalid request origin." }, { status: 403 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ ok: false, error: "Invalid change." }, { status: 400 }); }
  const { id, dishId } = await params;
  const result = await saveDishChange(prisma, id, dishId, input);
  if (result.ok) {
    revalidatePath("/custom-menus");
    revalidatePath(`/custom-menus/${id}`);
    revalidatePath(`/custom-menus/${id}/packet`);
  }
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
