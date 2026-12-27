import { hasRole } from "@/lib/auth/session";
import { requirePrepUser } from "@/lib/auth/prep-session";
import { prisma } from "@/lib/db/prisma";
import { DesktopSidebar } from "@/components/DesktopSidebar";
import { MobileNav } from "@/components/MobileNav";
import { CommandSearch } from "@/components/CommandSearch";
import { signOutAction } from "@/lib/auth/auth-actions";
import { ShallotMark, Wordmark } from "@/components/Brand";
import { SectionTabs } from "@/components/SectionTabs";
import { cleanupBadgeWhere } from "@/lib/cleanup/cleanup-badge";
import { getActiveVenue } from "@/lib/venues/venue";
import { VenueSwitcher } from "@/components/VenueSwitcher";

const ROLE_LABEL: Record<string, string> = {
  ADMIN: "Admin",
  MANAGER: "Manager",
  STAFF: "Staff",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePrepUser();
  // The search box queries /api/search as you type; the shell no longer loads the whole catalog.
  const [cleanup, invoices, venueScope] = await Promise.all([
    prisma.item.count({ where: cleanupBadgeWhere() }),
    // Staff can't open Invoices, so they get no count.
    hasRole(user, "MANAGER") ? prisma.invoiceDocument.count({ where: { reviewState: "NEEDS_ATTENTION" } }) : 0,
    getActiveVenue(user.homeVenueId),
  ]);
  const counts = { cleanup, invoices };
  const venueOptions = venueScope.venues.map(venue => ({ id: venue.id, name: venue.name, parentName: venue.parent?.name ?? null }));

  return (
    <div className="ops-theme flex min-h-screen bg-cream text-ink">
      {/* Sidebar */}
      <DesktopSidebar role={user.role} counts={counts} />

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-hairline bg-cream/95 px-4 backdrop-blur md:px-6">
          <div className="flex items-center gap-2 md:gap-4">
            <MobileNav role={user.role} counts={counts} />
            <span className="flex items-center gap-1.5 text-aubergine md:hidden">
              <ShallotMark className="h-6 w-6" />
              <Wordmark className="hidden text-lg leading-none min-[420px]:inline" />
            </span>
            <CommandSearch role={user.role} />
          </div>
          <div className="flex items-center gap-3 md:gap-4">
            <VenueSwitcher venues={venueOptions} activeId={venueScope.active?.id ?? null} />
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-ink">{user.name}</p>
              <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">
                {ROLE_LABEL[user.role] ?? user.role}
              </p>
            </div>
            <form action={signOutAction}>
              <button className="rounded-md border border-hairline px-3 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:border-ink hover:text-ink">
                Sign out
              </button>
            </form>
          </div>
        </header>

        <main className="print-full mx-auto w-full max-w-[100rem] flex-1 px-4 py-5 md:px-6 md:py-6"><SectionTabs role={user.role} counts={counts} />{children}</main>
      </div>
    </div>
  );
}
