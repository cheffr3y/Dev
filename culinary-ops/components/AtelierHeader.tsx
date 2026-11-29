import { LocalTime } from "./LocalTime";

export function AtelierHeader({ title, venue, date, dateLabel, guests, runTime, kicker = "Culinary Operations", printedAt }: {
  title: string; venue: string; date?: Date; dateLabel?: string; guests: number; runTime?: string | null; kicker?: string; printedAt?: Date;
}) {
  return <header className="atelier-header mb-6 border-t-4 border-[#4B1F3B] pt-3">
    <div className="flex justify-between gap-4 border-b border-[#E2DDD5] pb-2 font-mono text-[9px] uppercase tracking-widest text-zinc-500"><span>ANGRYSHALLOT // CULINARY ARCHIVE</span><span>{venue}</span></div>
    <p className="mt-4 font-display text-lg italic text-gold">{kicker}</p>
    <h1 className="atelier-title mt-1 font-display text-4xl leading-tight text-[#4B1F3B]">{title}</h1>
    <div className="atelier-metadata mt-4 flex flex-wrap gap-x-6 gap-y-2 border-y border-[#E2DDD5] py-3 text-[10px] tabular-nums text-zinc-600"><span>{date ? <>Service {dateLabel ?? <LocalTime date={date} mode="date" />}</> : "Menu launch"}</span><span>{guests} {date ? "guests" : "baseline covers"}</span><span>Run time: {runTime || "To be confirmed"}</span>{printedAt && <span>Printed <LocalTime date={printedAt} /></span>}</div>
  </header>;
}
