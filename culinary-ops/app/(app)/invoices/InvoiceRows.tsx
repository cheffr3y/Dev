import type { ReactNode } from "react";
import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { invoiceStateLabels, type InvoiceState } from "@/lib/invoices/inbox";
import type { InboxRow } from "@/lib/invoices/inbox-rows";
import { printTargetDate } from "@/lib/printing/print-options";
import { money } from "@/lib/recipes/costing";

const heading = "px-4 py-2.5 font-medium";

/** One table for every screen: rows become cards on a phone, so the roles are spelled out. */
export function InvoiceRows({ rows }: { rows: (InboxRow & { href: string })[] }) {
  if (!rows.length) return <Card><p className="p-5 text-sm text-zinc-500">No invoices match this view.</p></Card>;
  return <Card className="invoice-list overflow-hidden">
    <table role="table" aria-label="Invoices" className="block w-full text-left text-sm md:table">
      <thead role="rowgroup" className="hidden text-xs text-zinc-600 md:table-header-group"><tr role="row">
        <th role="columnheader" className={heading}>Vendor</th>
        <th role="columnheader" className={heading}>Invoice date</th>
        <th role="columnheader" className={heading}>Invoice #</th>
        <th role="columnheader" className={`${heading} text-right`}>Invoice total</th>
        <th role="columnheader" className={`${heading} text-right`}>Food total</th>
        <th role="columnheader" className={heading}>Status</th>
      </tr></thead>
      <tbody role="rowgroup" className="block md:table-row-group">{rows.map(row => <tr key={row.id} role="row" className="grid grid-cols-2 gap-3 border-t border-hairline p-4 first:border-t-0 md:table-row md:p-0">
        <td role="cell" className="col-span-2 min-w-0 md:max-w-80 md:px-4 md:py-3">
          <Link href={row.href} className="group block">
            <span className={`block break-words text-base font-medium underline decoration-hairline underline-offset-4 group-hover:decoration-current md:text-sm ${row.vendor ? "text-ink" : "text-watch-700"}`}>{row.vendor ?? "No vendor yet"}</span>{" "}
            <span className="mt-1 block break-all text-xs text-zinc-500">{row.filename}</span>
          </Link>{row.guessed.vendor && <FromScan />}
        </td>
        <Fact label="Invoice date" className="md:whitespace-nowrap">{row.date ? printTargetDate(row.date) : "—"}{row.guessed.date && <FromScan />}</Fact>
        <Fact label="Invoice #" className="break-words md:max-w-48">{row.number || "—"}{row.guessed.number && <FromScan />}</Fact>
        <Fact label="Invoice total" className="md:text-right">{row.totalCents == null ? "—" : <span className="tabular-nums">{money(row.totalCents / 100)}</span>}{row.guessed.totalCents && <FromScan />}</Fact>
        <Fact label="Food total" className="md:text-right">{row.foodCents == null ? row.accounting ? null : "—" : <span className="tabular-nums">{money(row.foodCents / 100)}</span>}{row.accounting && <span className="block text-xs text-zinc-500">{row.accounting}</span>}</Fact>
        <Fact label="Status"><Badge color={row.reviewState === "COMPLETE" ? "green" : row.reviewState === "NEEDS_ATTENTION" ? "amber" : "blue"}>{invoiceStateLabels[row.reviewState as InvoiceState] ?? "Needs review"}</Badge>{row.progress && <span className="mt-1 block text-xs text-zinc-500">{row.progress}</span>}</Fact>
      </tr>)}</tbody>
    </table>
  </Card>;
}

/** Read by the app and not confirmed by anyone yet. */
function FromScan() { return <span className="mt-0.5 block text-xs text-watch-700">From the scan</span>; }

function Fact({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return <td role="cell" className={`min-w-0 md:px-4 md:py-3 ${className}`}><span className="mb-1 block text-xs text-zinc-500 md:hidden">{label}</span>{children}</td>;
}
