import { z } from "zod";

// Event proposals (Jeff, 2026-12-01): the leadership decision pack, modelled on Foxtown's
// "Master Event Development & Evaluation Template" (12 sections, two approval gates).
// Everything the sponsor types lives in one versioned JSON plan; totals are calculated in
// proposal-math.ts and never stored, so the numbers can't drift from the lines.

export const PROPOSAL_STAGES = ["draft", "gate1-review", "gate1-approved", "gate2-approved", "declined", "complete"] as const;
export type ProposalStage = (typeof PROPOSAL_STAGES)[number];
export const STAGE_LABEL: Record<ProposalStage, string> = {
  "draft": "Draft",
  "gate1-review": "In Gate 1 review",
  "gate1-approved": "Gate 1 approved",
  "gate2-approved": "Gate 2 approved",
  "declined": "Declined",
  "complete": "Complete",
};
export const STAGE_COLOR: Record<ProposalStage, "gray" | "amber" | "blue" | "green" | "red"> = {
  "draft": "gray", "gate1-review": "amber", "gate1-approved": "blue", "gate2-approved": "green", "declined": "red", "complete": "gray",
};
export function stageOf(value: string): ProposalStage {
  return (PROPOSAL_STAGES as readonly string[]).includes(value) ? value as ProposalStage : "draft";
}

const text = (max = 4000) => z.string().max(max).default("");
const money = z.number().finite().min(0).max(10_000_000).nullable().default(null);
const count = z.number().finite().min(0).max(1_000_000).nullable().default(null);
const id = z.string().min(1).max(60);

export const revenueLineSchema = z.object({
  id,
  label: text(200),
  basis: text(200),
  units: count,
  rate: money,
  // Category A (pre-sold / contracted) vs Category B (speculative day-of).
  guaranteed: z.boolean().default(true),
  // Moves with paid attendance in the scenarios (tickets, bar) or stays put (a sponsorship).
  scales: z.boolean().default(true),
});

export const EXPENSE_KINDS = ["fixed", "per-guest", "pct-revenue"] as const;
export const expenseLineSchema = z.object({
  id,
  label: text(200),
  basis: text(300),
  owner: text(120), // who has the number; a blank amount prints as still to come from them
  kind: z.enum(EXPENSE_KINDS).default("fixed"),
  // fixed: dollars; per-guest: dollars × paid guests; pct-revenue: percent of gross revenue.
  amount: money,
});

export const RACI = ["R", "A", "C", "I"] as const;
export const RACI_LABEL: Record<(typeof RACI)[number], string> = { R: "Responsible", A: "Accountable", C: "Consulted", I: "Informed" };
export const staffLineSchema = z.object({
  id,
  unit: text(200),
  lead: text(200),
  raci: z.enum(RACI).default("R"),
  headcount: count,
  hours: count, // total staff hours for the event
  rate: money, // hourly; blank = salaried, not costed to the event
});

export const segmentSchema = z.object({
  id,
  start: text(10),
  end: text(10),
  title: text(200),
  roomId: z.string().max(150).default(""), // a Venue (room) id, or "" for free text below
  roomText: text(200),
  kitchenId: z.string().max(150).default(""), // room the food is executed from
  audience: text(120),
  guests: count,
  notes: text(1000),
});

export const synergyLineSchema = z.object({ id, facility: text(200), role: text(300), disruption: text(300), secondary: text(200) });
export const milestoneSchema = z.object({ id, daysOut: z.number().int().min(0).max(730).nullable().default(null), title: text(200), detail: text(500), ticketTarget: count });
export const channelSchema = z.object({ id, channel: text(120), share: z.number().finite().min(0).max(100).nullable().default(null) });
export const LEVELS = ["Low", "Med", "High", "Severe"] as const;
export const riskSchema = z.object({
  id, risk: text(200), likelihood: z.enum(LEVELS).default("Low"), impact: z.enum(LEVELS).default("Med"),
  mitigation: text(500), owner: text(120), trigger: text(200),
});
export const SIGNOFF_STATUSES = ["pending", "approved", "declined"] as const;
export const signoffSchema = z.object({
  id, gate: z.union([z.literal(1), z.literal(2)]), role: text(120), name: text(120),
  status: z.enum(SIGNOFF_STATUSES).default("pending"), date: text(20),
});
export const RECOMMENDATIONS = ["", "repeat", "modify", "retire"] as const;

export const proposalPlanSchema = z.object({
  version: z.literal(1).default(1),
  // Document control
  eventCode: text(20),
  sponsor: text(200),
  department: text(120),
  requestedGate: z.union([z.literal(1), z.literal(2)]).default(1),
  // 1 · Executive summary
  summary: text(2500),
  successMetric: text(300),
  headcount: count, // target paid guests
  capacity: count, // sellable seats (caps the upside scenario)
  headcountNote: text(120), // e.g. "50 seated dinner + open concert"
  // 2 · Strategic rationale
  objectives: text(2500),
  synergyCategory: text(200),
  repeatStatus: text(120),
  repeatNotes: text(2500),
  synergy: z.array(synergyLineSchema).max(30).default([]),
  // 3 · Run of show
  segments: z.array(segmentSchema).max(40).default([]),
  dietary: text(1500),
  seating: text(1500),
  // 4 · Revenue
  revenue: z.array(revenueLineSchema).max(40).default([]),
  // 5 · Costs
  useMenuFoodCost: z.boolean().default(true),
  expenses: z.array(expenseLineSchema).max(40).default([]),
  fringePct: z.number().finite().min(0).max(100).nullable().default(null),
  maxExposure: money, // non-refundable deposits at risk if nothing sells
  // 6 · Logistics
  kitchenPlan: text(2000),
  kitchenLoad: text(120),
  warmers: text(120),
  weatherPlan: text(2000),
  weatherTrigger: text(120),
  backupLocation: text(200),
  parking: text(300),
  soundCurfew: text(300),
  restrooms: text(300),
  // 7 · Staffing (RACI)
  staff: z.array(staffLineSchema).max(30).default([]),
  // 8 · Marketing
  milestones: z.array(milestoneSchema).max(20).default([]),
  channels: z.array(channelSchema).max(20).default([]),
  // 9 · Risks
  risks: z.array(riskSchema).max(30).default([]),
  // 10–11 · Gates
  gate1Budget: money,
  signoffs: z.array(signoffSchema).max(20).default([]),
  // 12 · Reconciliation (filled in after the event)
  actualGuests: count,
  actualRevenue: money,
  actualCost: money,
  varianceNotes: text(2500),
  targetNps: z.number().finite().min(-100).max(100).nullable().default(null),
  actualNps: z.number().finite().min(-100).max(100).nullable().default(null),
  feedback: text(2500),
  recommendation: z.enum(RECOMMENDATIONS).default(""),
  recommendationNotes: text(1500),
});

export type ProposalPlan = z.infer<typeof proposalPlanSchema>;
export type RevenueLine = z.infer<typeof revenueLineSchema>;
export type ExpenseLine = z.infer<typeof expenseLineSchema>;
export type StaffLine = z.infer<typeof staffLineSchema>;
export type Segment = z.infer<typeof segmentSchema>;

export function newId(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

// Read a stored plan; anything unreadable falls back to an empty plan rather than crashing the page.
export function readPlan(value: unknown): ProposalPlan {
  const parsed = proposalPlanSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : proposalPlanSchema.parse({});
}

// A new proposal starts with the template's rows already named, so the sponsor fills numbers
// in rather than inventing structure. No dollar figures are pre-filled: the template's sample
// numbers are examples, not Foxtown standards.
export function starterPlan(): ProposalPlan {
  let n = 0;
  const k = (p: string) => `${p}-${++n}`;
  return proposalPlanSchema.parse({
    requestedGate: 1,
    synergy: [
      { id: k("syn"), facility: "Kitchen (food executed from)", role: "", disruption: "", secondary: "Cost center" },
      { id: k("syn"), facility: "Foxtown Brewpub", role: "", disruption: "", secondary: "" },
    ],
    segments: [
      { id: k("seg"), title: "Load-in, sound check & mise en place", audience: "Staff & vendors" },
      { id: k("seg"), title: "Guest arrival", audience: "Ticketed guests" },
      { id: k("seg"), title: "Service", audience: "Ticketed guests" },
      { id: k("seg"), title: "Egress, breakdown & turnover", audience: "Staff" },
    ],
    revenue: [
      { id: k("rev"), label: "Ticket", basis: "Pre-sold ticket", guaranteed: true, scales: true },
      { id: k("rev"), label: "Sponsorship", basis: "Invoiced contract", guaranteed: true, scales: false },
      { id: k("rev"), label: "Bar sales", basis: "POS on site", guaranteed: false, scales: true },
    ],
    expenses: [
      { id: k("exp"), label: "Beverage COGS", basis: "Pour cost on bar sales", owner: "Beverage Director", kind: "per-guest" },
      { id: k("exp"), label: "Talent, staging & A/V", basis: "", kind: "fixed" },
      { id: k("exp"), label: "Rentals (linen, glassware, heat)", basis: "", owner: "Director of Hospitality", kind: "fixed" },
      { id: k("exp"), label: "Marketing & creative", basis: "", owner: "Marketing Lead", kind: "fixed" },
      { id: k("exp"), label: "Ticketing & card fees", basis: "% of gross revenue", owner: "Controller", kind: "pct-revenue" },
      { id: k("exp"), label: "Stewarding & sanitation", basis: "", owner: "Head of Facilities", kind: "fixed" },
      { id: k("exp"), label: "Contingency reserve", basis: "", kind: "fixed" },
    ],
    staff: [
      { id: k("stf"), unit: "Culinary (BOH)", lead: "Executive Chef", raci: "A" },
      { id: k("stf"), unit: "Banquet service & FOH", lead: "Director of Hospitality", raci: "R" },
      { id: k("stf"), unit: "Beverage", lead: "Beverage Director", raci: "R" },
      { id: k("stf"), unit: "Marketing", lead: "Marketing Lead", raci: "C" },
      { id: k("stf"), unit: "Finance", lead: "Controller", raci: "I" },
      { id: k("stf"), unit: "Facilities & security", lead: "Head of Facilities", raci: "R" },
    ],
    milestones: [
      { id: k("ms"), daysOut: 45, title: "On-sale / presale launch" },
      { id: k("ms"), daysOut: 14, title: "Checkpoint 1: minimum presale" },
      { id: k("ms"), daysOut: 7, title: "Checkpoint 2: hard go / no-go" },
    ],
    channels: [
      { id: k("ch"), channel: "Email list" },
      { id: k("ch"), channel: "Social" },
      { id: k("ch"), channel: "In-venue signage" },
    ],
    risks: [
      { id: k("rsk"), risk: "Slow ticket sales", likelihood: "Med", impact: "High" },
      { id: k("rsk"), risk: "Severe weather", likelihood: "Low", impact: "High" },
      { id: k("rsk"), risk: "Product shortage", likelihood: "Low", impact: "Med" },
      { id: k("rsk"), risk: "Talent cancellation", likelihood: "Low", impact: "High" },
    ],
    signoffs: [
      ...["Ownership", "CFO", "Dir. of Hospitality", "General Manager"].map(role => ({ id: k("so"), gate: 1, role })),
      ...["Ownership", "CFO", "Dir. of Hospitality", "Executive Chef"].map(role => ({ id: k("so"), gate: 2, role })),
    ],
  });
}

// "FHG-DOC-2027-STA-SWEET": the template's reference format, filled from what we know.
export function documentRef(date: Date | null, venueCode: string | null | undefined, eventCode: string) {
  const year = date ? date.getUTCFullYear() : "YYYY";
  return `FHG-DOC-${year}-${venueCode || "PROP"}-${eventCode.trim().toUpperCase() || "CODE"}`;
}
