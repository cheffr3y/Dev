import { requirePrepUser } from "@/lib/auth/prep-session";

// Daily prep and Closeout are tabs in the shared Kitchen section bar; this layout only checks access.
export default async function PrepLayout({ children }: { children: React.ReactNode }) {
  await requirePrepUser();
  return <>{children}</>;
}
