import type { IngredientMeasure } from "../ingredients/measurements";
import { VENUE_DIRECTORY, normalizedVenueName } from "../venues/venue-directory";

export type InvoicePack = { unit: string | null; packQty: number | null; packUnit: string | null; rawCode?: string | null };
export function invoicePackDefaults(unit: string, item?: IngredientMeasure | null, learned?: InvoicePack | null) {
  const measured = unit.trim().match(/^(\d+(?:\.\d+)?)\s*(oz|lb|kg|g|gal|qt|ml|l|each|ea)\b/i);
  if (measured) return { unit, packQty: Number(measured[1]), packUnit: measured[2].toLowerCase() };
  if (learned?.packQty && learned.packUnit) return { unit: unit || learned.unit || "case", packQty: learned.packQty, packUnit: learned.packUnit };
  if (item?.packQty && item.packUnit) return { unit: unit || "case", packQty: item.packQty, packUnit: item.packUnit };
  const billed = unit;
  const measuredUnit=/^(?:oz|lb|lbs|kg|g|gal|qt|ml|l|each|ea|pc)$/i.test(billed);
  return { unit: billed, packQty: measuredUnit ? 1 : null, packUnit: /^(?:ea|pc)$/i.test(billed) ? "each" : measuredUnit ? billed : item?.unit || "" };
}

export function invoiceDetailsFromText(pages: { text: string }[], venues: { id: string; name: string }[]) {
  const text = pages.map(page => page.text).join("\n"), dates = new Set<string>();
  const datePatterns=[/\b(?:INV(?:OICE)?\s*DATE|DATE\s+OF\s+INVOICE)\s*[:|]?\s*(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/gi,/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\s*\n[^\n]{0,120}\bINV(?:OICE)?\s*DATE\b/gi];
  for (const pattern of datePatterns) for(const match of text.matchAll(pattern)) {
    const year = Number(match[3]) + (match[3].length === 2 ? 2000 : 0), month = Number(match[1]), day = Number(match[2]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (year >= 2000 && year <= 2100 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) dates.add(date.toISOString().slice(0, 10));
  }
  const lines = pages.flatMap(page=>page.text.split(/\b(?:ORDERED|SHIPPED|DESCRIPTION INFO|QTY\s+UOM)\b/i)[0].split(/\r?\n/)).map(normalizedVenueName);
  const matches = venues.filter(venue => {
    const directory = VENUE_DIRECTORY.find(entry => normalizedVenueName(entry.name) === normalizedVenueName(venue.name));
    const names = [venue.name, ...(directory?.aliases ?? [])].map(normalizedVenueName).filter(name => name.length >= 6);
    return names.some(name => lines.some(line => line.includes(name)));
  });
  return { date: dates.size === 1 ? [...dates][0] : "", venueId: matches.length === 1 ? matches[0].id : "",
    currency: "USD" as const };
}

/** Contents per billed unit. Qty lives in its own grid column. */
export function parseInvoicePack(text: string) {
  // "fl oz" is two words; fold its spellings into one token first so "case (64 fl oz)" parses (it is also what formatInvoicePack writes).
  const value=text.trim().toLowerCase().replace(/\bfl(?:uid)?\.?\s*(?:oz|ounces?)\b|\bfloz\b/g,"floz").replace(/\b(?:lbs|pounds?)\b/g,"lb").replace(/\bounces?\b/g,"oz");
  const unit="(floz|oz|lb|kg|g|gr|gal|qt|pt|ml|l|each|ea|pc)";
  const number="(\\d+(?:\\.\\d+)?)";
  const counted=value.match(new RegExp(`^${number}\\s*[/x]\\s*${number}\\s*${unit}(?:\\s+(?:pk|cs|case|pack))?$`));
  const sized=value.match(new RegExp(`^${number}\\s*${unit}\\s*[x×]\\s*${number}$`));
  const billed=value.match(new RegExp(`^(?:1\\s*)?([a-z]+)\\s*(?:\\(|of\\s+)${number}\\s*${unit}\\)?$`));
  const simple=value.match(new RegExp(`^${number}\\s*${unit}(?:\\s+(cs|case|bag|box|pk|pack|pc))?$`));
  let packQty:number, packUnit:string, purchaseUnit:string;
  if(counted){packQty=Number(counted[1])*Number(counted[2]);packUnit=counted[3];purchaseUnit="case";}
  else if(sized){packQty=Number(sized[1])*Number(sized[3]);packUnit=sized[2];purchaseUnit="case";}
  else if(billed){purchaseUnit=billed[1];packQty=Number(billed[2]);packUnit=billed[3];}
  else if(simple){packQty=Number(simple[1]);packUnit=simple[2];purchaseUnit=simple[3]|| (packQty===1?packUnit:"case");}
  else return null;
  if(!Number.isFinite(packQty)||packQty<=0||packQty>1e8)return null;
  return {unit:purchaseUnit,packQty,packUnit:packUnit.replace(/^(ea|pc)$/,"each").replace(/^gr$/,"g").replace(/^floz$/,"fl oz")};
}
/**
 * The pack box shows "case" when no billed unit was read ("case (5 lb)"); store that same
 * unit so the line isn't held for "Enter the billed unit" while the screen already says case.
 */
export function withBilledUnit<T extends InvoicePack>(pack: T): T {
  return pack.unit?.trim() || !(pack.packQty && pack.packUnit) ? pack : { ...pack, unit: "case" };
}

export function formatInvoicePack(pack: InvoicePack) {
  return pack.packQty && pack.packUnit ? `${pack.unit||"case"} (${pack.packQty} ${pack.packUnit})` : "";
}
