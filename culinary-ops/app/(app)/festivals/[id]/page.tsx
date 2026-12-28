import { sentenceCase } from "@/lib/format/sentence-case";
import { VenueOptions } from "@/components/VenueOptions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { getVenues } from "@/lib/venues/venue";
import { money } from "@/lib/recipes/costing";
import { buildForecast } from "@/lib/menus/festival";
import { buildBanquetPlan, banquetRecipeSelect, type BanquetLine } from "@/lib/banquets/banquet";
import { Badge, Button, Card, CardHeader, Field, DateInput, Input, PageHeader, Select, StatCard, Textarea } from "@/components/ui";
import { STATUS_COLOR, EVENT_STATUSES as STATUSES, statusLabel } from "@/lib/banquets/event-status";
import { updateFestival, deleteFestival, addTent, updateTent, removeTent } from "../actions";
import { FestivalTabs } from "./FestivalTabs";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { festivalTodo } from "@/lib/menus/festival-todo";

const CONFIDENCES = ["LOW", "MEDIUM", "HIGH"] as const;
const CONFIDENCE_COLOR = { LOW: "red", MEDIUM: "amber", HIGH: "green" } as const;

export default async function FestivalOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");

  const [festival, venues] = await Promise.all([
    prisma.festival.findUnique({
      where: { id },
      include: {
        venue: true,
        tents: { orderBy: { sortOrder: "asc" }, include: { _count: { select: { menuItems: true } } } },
        menuItems: {
          include: { recipe: { select: { id: true, name: true, yieldUnit: true } } },
          orderBy: { sortOrder: "asc" },
        },
      },
    }),
    getVenues(),
  ]);
  if (!festival) notFound();

  // Forecast + est. food cost — same live math the menu/builds pages use.
  const forecast = buildForecast(
    { attendance: festival.expectedAttendance, captureRate: festival.captureRate, bufferPct: festival.bufferPct },
    festival.menuItems.map((mi) => ({
      id: mi.id,
      mixPct: mi.mixPct,
      price: mi.price,
      chefOverride: mi.chefOverride,
      bufferPctOverride: mi.bufferPctOverride,
    })),
  );
  const rowById = new Map(forecast.rows.map((r) => [r.id, r]));

  // Full catalog with the fields the rollup engine needs, so sub-recipes
  // explode down to raw purchasable items — the events-page loading pattern.
  const linked = festival.menuItems.filter((mi) => mi.recipe);
  const catalog = linked.length
    ? await prisma.recipe.findMany({ select: { ...banquetRecipeSelect, name: true } })
    : [];

  const lines: BanquetLine[] = linked.map((mi) => ({
    recipeId: mi.recipeId!,
    recipeName: mi.recipe!.name,
    orderedQty: rowById.get(mi.id)?.finalPrepPortions ?? 0,
    unit: mi.recipe!.yieldUnit,
  }));
  const plan = buildBanquetPlan(lines, catalog);

  const projectedCovers = Math.round(festival.expectedAttendance * festival.captureRate);
  const base = `/festivals/${festival.id}`;

  // Roadmap 4.8: lead with what is unfinished, not with $0 totals.
  const todo = festivalTodo({ ...festival, tents: festival.tents.length, mixPctSum: forecast.totals.mixPctSum, incompleteDishes: plan.incompleteDishes,
    items: festival.menuItems.map(mi => ({ recipeLinked: !!mi.recipe, price: mi.price })) });
  const tabHref = { overview: "#festival-details", menu: `${base}/menu`, accounting: `${base}/accounting` } as const;

  return (
    <div>
      <div className="no-print mb-4">
        <Link href="/festivals" className="text-sm text-action hover:underline">
          Back to festivals
        </Link>
      </div>

      <PageHeader
        title={festival.name}
        subtitle={`${festival.date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}${festival.venue ? `, ${festival.venue.name}` : ""}`}
        action={
          <div className="flex items-center gap-2">
            <Badge color={CONFIDENCE_COLOR[festival.forecastConfidence]}>
              {sentenceCase(festival.forecastConfidence)} confidence
            </Badge>
            <Badge color={STATUS_COLOR[festival.status]}>{sentenceCase(festival.status)}</Badge>
          </div>
        }
      />

      <FestivalTabs festivalId={festival.id} />

      <Card className="mb-6" aria-label="Still to fill in">
        <CardHeader>{todo.length ? `Still to fill in (${todo.length})` : "Plan complete"}</CardHeader>
        {todo.length ? <ul className="divide-y divide-zinc-100">{todo.map(item => <li key={item.key}>
          <Link href={tabHref[item.tab]} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-zinc-50">
            <span>{item.text}</span><span className="shrink-0 text-xs text-zinc-500">{item.tab === "overview" ? "Assumptions" : item.tab === "menu" ? "Menu & forecast" : "Accounting"}</span>
          </Link></li>)}</ul>
          : <p className="px-5 py-3 text-sm text-zinc-600">Attendance, menu, recipes, prices, labor and expenses are all in. Totals below are complete.</p>}
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Attendance" value={festival.expectedAttendance.toLocaleString()} sub="expected" />
        <StatCard
          label="Projected covers"
          value={projectedCovers.toLocaleString()}
          sub={`${Math.round(festival.captureRate * 100)}% capture rate`}
        />
        <StatCard label="Projected revenue" value={forecast.totals.portions > 0 ? money(forecast.totals.revenue) : "—"} sub={forecast.totals.portions > 0 ? `${forecast.totals.portions.toLocaleString()} portions` : "Not forecast yet — set the menu mix"} />
        <StatCard
          label={plan.costComplete && todo.length === 0 ? "Food cost" : "Food cost estimate"}
          value={forecast.totals.portions > 0 ? money(plan.totalCost) : "—"}
          sub={forecast.totals.portions > 0 ? (forecast.totals.revenue > 0 ? `${((plan.totalCost / forecast.totals.revenue) * 100).toFixed(1)}% of revenue` : undefined) : "Not forecast yet"}
        />
      </div>

      {festival.weatherNotes && (
        <Card className="mt-4 bg-watch-50 p-4">
          <p className="text-sm text-watch-900">Weather: {festival.weatherNotes}</p>
        </Card>
      )}
      {festival.notes && (
        <Card className="mt-4 bg-watch-50 p-4">
          <p className="whitespace-pre-line text-sm text-watch-900">Notes: {festival.notes}</p>
        </Card>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Tents */}
        <Card>
          <CardHeader>Tents</CardHeader>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <tbody className="divide-y divide-zinc-100">
              {festival.tents.length === 0 && (
                <tr>
                  <td className="px-4 py-6 text-center text-zinc-500">
                    No tents yet — add BBQ Tent, Taco Tent, Desserts…
                  </td>
                </tr>
              )}
              {festival.tents.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-2">
                    {canEdit ? (
                      <form action={updateTent} className="inline-flex items-center gap-1">
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="festivalId" value={festival.id} />
                        <input
                          name="name"
                          defaultValue={t.name}
                          className="rounded border border-zinc-300 px-1.5 py-0.5 text-sm"
                        />
                        <button className="no-print rounded border border-zinc-300 px-1.5 py-0.5 text-xs hover:bg-zinc-100">
                          Save
                        </button>
                      </form>
                    ) : (
                      <span className="font-medium text-zinc-800">{t.name}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-right text-zinc-500">
                    {t._count.menuItems} item{t._count.menuItems === 1 ? "" : "s"}
                  </td>
                  {canEdit && (
                    <td className="px-4 py-2 text-right no-print">
                      <form action={removeTent}>
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="festivalId" value={festival.id} />
                        <button
                          className="text-xs text-safety-500 hover:underline"
                          title="Removes the tent AND its menu items"
                        >
                          Remove tent &amp; its items
                        </button>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table></div>
          {canEdit && (
            <div className="border-t border-zinc-100 p-4 no-print">
              <form action={addTent} className="flex items-end gap-2">
                <input type="hidden" name="festivalId" value={festival.id} />
                <div className="flex-1">
                  <Field label="Add tent">
                    <Input name="name" required placeholder="BBQ Tent" />
                  </Field>
                </div>
                <Button type="submit" variant="secondary">
                  Add
                </Button>
              </form>
            </div>
          )}
        </Card>

        {/* Assumptions */}
        {canEdit ? (
          <Card id="festival-details" className="scroll-mt-20">
            <CardHeader>Assumptions</CardHeader>
            <form action={updateFestival} className="space-y-3 p-4">
              <input type="hidden" name="id" value={festival.id} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Name">
                  <Input name="name" required defaultValue={festival.name} />
                </Field>
                <Field label="Date">
                  <DateInput name="date" required defaultValue={festival.date.toISOString().slice(0, 10)} />
                </Field>
                <Field label="Expected attendance">
                  <Input name="expectedAttendance" type="number" min="0" defaultValue={festival.expectedAttendance} />
                </Field>
                <Field label="Capture rate (%)">
                  <Input
                    name="captureRate"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    defaultValue={Math.round(festival.captureRate * 100)}
                  />
                </Field>
                <Field label="Buffer (%)">
                  <Input
                    name="bufferPct"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    defaultValue={Math.round(festival.bufferPct * 100)}
                  />
                </Field>
                <Field label="Confidence">
                  <Select name="forecastConfidence" defaultValue={festival.forecastConfidence}>
                    {CONFIDENCES.map((c) => (
                      <option key={c} value={c}>
                        {c.charAt(0) + c.slice(1).toLowerCase()}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Status">
                  <Select name="status" defaultValue={festival.status}>
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {statusLabel(s)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Venue">
                  <Select name="venueId" defaultValue={festival.venueId ?? ""}>
                    <option value="">— none —</option>
                    <VenueOptions venues={venues} current={festival.venue} />
                  </Select>
                </Field>
              </div>
              <Field label="Weather notes">
                <Input name="weatherNotes" defaultValue={festival.weatherNotes ?? ""} />
              </Field>
              <Field label="Notes">
                <Textarea name="notes" defaultValue={festival.notes ?? ""} />
              </Field>
              <Button type="submit">Save assumptions</Button>
            </form>
          </Card>
        ) : (
          <Card id="festival-details" className="scroll-mt-20">
            <CardHeader>Assumptions</CardHeader>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 text-sm">
              <div>
                <dt className="text-[13px] text-muted">Capture rate</dt>
                <dd className="text-zinc-800">{Math.round(festival.captureRate * 100)}%</dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">Buffer</dt>
                <dd className="text-zinc-800">{Math.round(festival.bufferPct * 100)}%</dd>
              </div>
            </dl>
          </Card>
        )}
      </div>

      {canEdit && (
        <Card className="no-print mt-6">
          <div className="flex items-center justify-between p-4">
            <p className="text-sm text-zinc-500">Deletes the festival, its tents, menu lines, and on-hand counts.</p>
            <form action={deleteFestival}>
              <input type="hidden" name="id" value={festival.id} />
              <ConfirmSubmitButton variant="danger" message={`Delete the festival ${festival.name}, its tents, menu lines and on-hand counts? This can't be undone.`}>
                Delete festival
              </ConfirmSubmitButton>
            </form>
          </div>
        </Card>
      )}
    </div>
  );
}
