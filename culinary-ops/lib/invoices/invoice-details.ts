import { invoiceTableHeader } from "./invoice-layout";

/** Vendor, date, number and total read from an invoice's saved text. They are guesses: each stays null unless the text gives one clear answer. */
export type InvoiceDetails = { vendorId: string | null; date: string | null; number: string | null; totalCents: number | null };

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DATE = String.raw`(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-](?:\d{4}|\d{2})|(?:${MONTHS.join("|")})[A-Z]*\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}[-\s](?:${MONTHS.join("|")})[A-Z]*[-\s](?:\d{4}|\d{2}))(?![\w/-])`;
const INVOICE_DATE = String.raw`\b(?:INV(?:OICE)?\s*DATE|DATE\s+OF\s+INVOICE)\b`;

/** US invoices write the month first. Impossible dates, such as February 31, are not dates. */
function isoDate(text: string): string | null {
  const parts: string[] = text.toUpperCase().match(/[A-Z]+|\d+/g) ?? [], word = parts.findIndex(part => /[A-Z]/.test(part));
  const [year, month, day] = word >= 0 ? [parts[2], MONTHS.indexOf(parts[word].slice(0, 3)) + 1, parts[word ? 0 : 1]]
    : parts[0].length === 4 ? parts : [parts[2], parts[0], parts[1]];
  const full = Number(year) + (String(year).length === 2 ? 2000 : 0), date = new Date(Date.UTC(full, Number(month) - 1, Number(day)));
  return full >= 2000 && full <= 2100 && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day) ? date.toISOString().slice(0, 10) : null;
}
const isDate = (text: string) => new RegExp(`^${DATE}$`, "i").test(text);
const isNumber = (text: string) => /^[A-Z0-9][A-Z0-9/-]{2,19}$/i.test(text) && (text.match(/\d/g)?.length ?? 0) >= 3 && !isDate(text);
/** One clear answer, or none. */
const only = <T,>(values: Iterable<T | null>): T | null => { const found = [...new Set([...values].filter(value => value !== null))]; return found.length === 1 ? found[0] : null; };

/** "INVOICE NO  INVOICE DATE  ROUTE NO" above "55012  03/04/2026  12": used only when every heading has exactly one value. */
function headedValues(lines: string[], heading: RegExp): string[] {
  const label = /(?:[A-Z.]+\s+)?(?:NUMBER\b|NUM\b|NO\b\.?|#|DATE\b)/gi;
  return lines.flatMap((line, index) => {
    const labels = line.match(label) ?? [], values = (lines[index + 1] ?? "").split(/\s+/).filter(Boolean);
    const at = labels.findIndex(text => heading.test(text.trim()));
    return at >= 0 && !line.replace(label, "").replace(/[\s:|]/g, "") && labels.length === values.length ? [values[at]] : [];
  });
}

// Blank lines and wide gaps carry nothing, and repeated ones make the patterns below slow.
const tidy = (text: string) => text.split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);

export function readInvoiceDate(raw: string): string | null {
  const text = tidy(raw).join("\n");
  const read = (pattern: string) => [...text.matchAll(new RegExp(pattern, "gim"))].map(match => isoDate(match[1]));
  // The date can sit on the line above its label, but only when the label has none of its own.
  const labelled = [...read(`${INVOICE_DATE}\\s*[:|]?\\s*${DATE}`), ...read(`${DATE}\\s*\\n[^\\n]{0,120}${INVOICE_DATE}(?!\\s*[:|]?\\s*\\d)`),
    ...headedValues(text.split("\n"), /^INV(?:OICE)?\s+DATE$/i).filter(isDate).map(isoDate)];
  // A bare "DATE" counts only when nothing names the invoice date. "DUE DATE" and "SHIP DATE" are different dates.
  return only(labelled.some(Boolean) ? labelled : read(`(?:^|[^A-Z\\s])[^\\S\\n]*DATE[^\\S\\n]*[:|]?[^\\S\\n]*${DATE}`));
}

function readNumber(text: string): string | null {
  const value = String.raw`([A-Z0-9][A-Z0-9/-]{2,19})(?![\w./,-])`;
  const labelled = [...text.matchAll(new RegExp(String.raw`\bINV(?:OICE)?[^\S\n]*(?:NUMBER\b|NUM\b|NO\b|#)[^\S\n]*[.:#|]*[^\S\n]*${value}`, "gi"))].map(match => match[1]);
  const found = [...labelled, ...headedValues(text.split("\n"), /^INV(?:OICE)?\s*(?:NUMBER|NUM|NO\.?|#)$/i)].filter(isNumber);
  const bare = () => [...text.matchAll(new RegExp(String.raw`\bINVOICE[^\S\n]*:?[^\S\n]+${value}`, "gi"))].map(match => match[1]).filter(isNumber);
  return only((found.length ? found : bare()).map(number => number.toUpperCase()));
}

const MONEY = String.raw`\$?\s*(-?\s*\(?\$?(?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2}\)?-?)`;
// The clearest name wins. A plain "TOTAL" may not follow another word, so page, tax and case totals don't count.
const TOTALS = [
  String.raw`\b(?:INV(?:OICE)?\s+TOTAL|TOTAL\s+INVOICE(?:\s+AMOUNT)?|INVOICE\s+AMOUNT)\b`,
  String.raw`\b(?:GRAND\s+TOTAL|TOTAL\s+(?:AMOUNT\s+)?DUE|AMOUNT\s+DUE|PAY\s+THIS\s+AMOUNT|TOTAL\s+AMOUNT)\b`,
  String.raw`(?:\bBALANCE\s+DUE\b|(?:^|[^A-Z\s])[^\S\n]*TOTAL\b)`,
];
function readTotal(text: string): number | null {
  for (const label of TOTALS) {
    const amounts = [...text.matchAll(new RegExp(`${label}[^\\S\\n]*(?:\\(?(?:USD|US\\$)\\)?)?[^\\S\\n]*[:|]?[^\\S\\n]*(?:\\n[^\\S\\n]*)?${MONEY}[^\\S\\n]*(?:USD|US\\$)?[^\\S\\n]*$`, "gim"))]
      .map(match => Math.round(Number(match[1].replace(/[^\d.]/g, "")) * 100) * (/[-(]/.test(match[1]) ? -1 : 1)).filter(cents => cents !== 0 && Math.abs(cents) <= 2_000_000_000);
    if (amounts.length) return only(amounts);
  }
  return null;
}

const nameWords = (value: string) => value.toUpperCase().replace(/&/g, " AND ").replace(/['’.]/g, "").replace(/[^A-Z0-9]+/g, " ").trim().split(" ")
  .filter(word => !["AND", "THE", "INC", "LLC", "LTD", "CO", "CORP", "CORPORATION", "COMPANY"].includes(word)).join(" ");
function readVendor(lines: string[], vendors: { id: string; name: string }[]): string | null {
  const text = lines.map(line => ` ${nameWords(line)} `);
  const found = vendors.map(vendor => ({ id: vendor.id, name: nameWords(vendor.name) })).filter(vendor => vendor.name.length >= 4 && text.some(line => line.includes(` ${vendor.name} `)));
  // "Harbor Fish" is inside "Harbor Fish Market": the longer name is the one on the page.
  return only(found.filter(vendor => !found.some(other => other.name !== vendor.name && ` ${other.name} `.includes(` ${vendor.name} `))).map(vendor => vendor.id));
}

/** `products` are the rows already read as purchases, so a brand in a description isn't taken for the vendor. A row with no price may be the vendor's own heading ("ROUTE66 MEATS"). */
export function readInvoiceDetails(draft: { pages: { text: string }[]; lines: { rawText: string }[] }, vendors: { id: string; name: string }[]): InvoiceDetails {
  const lines = draft.pages.flatMap(page => tidy(page.text)), text = lines.join("\n");
  const table = lines.findIndex(line => invoiceTableHeader.test(line)), products = new Set(draft.lines.filter(line => /\d\.\d{2}\b/.test(line.rawText)).flatMap(line => tidy(line.rawText)));
  const rest = lines.filter(line => !products.has(line));
  return { vendorId: readVendor(table > 0 ? lines.slice(0, table) : [], vendors) ?? readVendor(rest, vendors), date: readInvoiceDate(text), number: readNumber(text), totalCents: readTotal(text) };
}
