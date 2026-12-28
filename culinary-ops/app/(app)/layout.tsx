import Link from "next/link";
import { hasRole } from "@/lib/auth/session";
import { requirePrepUser } from "@/lib/auth/prep-session";
import { prisma } from "@/lib/db/prisma";
import { AccountMenu } from "@/components/AccountMenu";
import { TopNav } from "@/components/TopNav";
import { PaperFonts } from "@/components/PaperFonts";
import { MobileNav } from "@/components/MobileNav";
import { CommandSearch } from "@/components/CommandSearch";
import { Brand } from "@/components/Brand";
import { SectionTabs } from "@/components/SectionTabs";
import { cleanupBadgeWhere } from "@/lib/cleanup/cleanup-badge";
import { getActiveVenue } from "@/lib/venues/venue";
import { VenueSwitcher } from "@/components/VenueSwitcher";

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
    // Printed pages keep their look: bg-cream is white on screen but the old tint on paper, and the
    // column inside a row is how the pages have always been broken across sheets.
    <div className="ops-theme flex min-h-screen bg-cream text-ink">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="on-brand no-print sticky top-0 z-40 flex min-h-[var(--top-bar)] shrink-0 items-center gap-3 bg-brand px-4 py-2 text-white md:px-7 lg:gap-4 xl:gap-7">
          <MobileNav role={user.role} counts={counts} />
          <Link href="/" aria-label="angryshallot home" className="inline-flex min-h-11 items-center rounded-lg max-[419px]:[&_.font-wordmark]:hidden">
            <Brand />
          </Link>
          <TopNav role={user.role} counts={counts} />
          <div className="ml-auto flex min-w-0 items-center gap-2 md:gap-3">
            <VenueSwitcher venues={venueOptions} activeId={venueScope.active?.id ?? null} />
            <CommandSearch role={user.role} />
            <AccountMenu name={user.name} role={user.role} />
          </div>
        </header>
        <SectionTabs role={user.role} counts={counts} />
        <main className="page-main print-full w-full flex-1 px-4 py-5 md:px-7 md:pb-10 md:pt-8">{children}</main>
      </div>
      <PaperFonts />
    </div>
  );
}
