/* checks.ts
   "Needs checking" reasons for the Compare screen (07.12.26, critique 3:
   Compare is the coach's data-quality tool first). No field or calculation
   changes; a check confirmed with the farmer (checkConfirm.ts) leaves the
   list. The limits are placeholders until the validation proposal is
   decided. */

import { useEffect, useMemo, useState } from "react";
import type { HouseholdRecord } from "./dataModel";
import { compareSummary, type CompareSummary } from "./compare";
import { recordProgress } from "./recordProgress";
import { syncConfigured, syncStatus } from "./sync";
import { calcProfile, num } from "./calc";
import { belowOfficialMonths, validConfirmations } from "./checkConfirm";
import { imsComparisons } from "./imsArea";
import { blankFields, foodSpending, imsCocoaOverFarm, missingCostParts, salesVolumeProblems, sharecropProblems } from "./entryChecks";

/** Reasons about how the record was captured: shown as chips, but they don't
 *  put a household on the Needs checking list (JB 07.12.26: with real data
 *  almost every household was listed for "Steps not complete"). */
export const PROCESS_REASONS: ReadonlySet<CheckReason> = new Set<CheckReason>(["incomplete", "not_uploaded"]);

export type CheckReason =
  | "incomplete" | "not_uploaded" | "unknowns"
  | "no_area" | "area_ims" | "no_sales" | "below_official" | "farm_loss" | "loss" | "labour"
  | "yield" | "price" | "cost"
  // From the LIRP 2025-26 data check (entryChecks.ts, JB 10.12.26).
  | "blanks" | "cocoa_costs" | "no_members" | "no_food" | "ims_sum" | "sharecrop" | "sales_volume";

/** Data to correct: red chip with "!" (JB 09.12.26). Every
 *  other check is amber "check with farmer". */
export const SEVERE_CHECKS = new Set<CheckReason>(["labour", "no_area", "no_sales", "cocoa_costs", "no_members", "no_food", "ims_sum"]);

/** Values to check with the farmer: amber chip. */
const FARMER_CHECKS = new Set<CheckReason>(["loss", "farm_loss", "yield", "price", "cost", "area_ims", "below_official", "blanks", "sharecrop", "sales_volume"]);

/** Chip level: data to correct, check with farmer, confirmed, or a process chip. */
export type CheckLevel = "fix" | "farmer" | "done" | "plain";
export function checkLevel(reason: CheckReason, confirmed?: { note: string }): CheckLevel {
  if (confirmed) return "done";
  if (SEVERE_CHECKS.has(reason)) return "fix";
  return FARMER_CHECKS.has(reason) ? "farmer" : "plain";
}

/** Rows of the "What the checks mean" box: chips and their explanation. */
export const CHECK_INFO: [CheckReason[], string][] = [
  [["loss", "farm_loss"], "chk_help_loss"],
  [["no_area", "no_sales", "cocoa_costs", "no_members", "no_food"], "chk_help_missing"],
  [["blanks"], "chk_help_blanks"],
  [["area_ims", "ims_sum"], "chk_help_area_ims"],
  [["sharecrop", "sales_volume"], "chk_help_linked"],
  [["below_official"], "chk_help_official"],
  [["yield", "price", "cost"], "chk_help_unusual"],
  [["labour"], "chk_help_labour"],
  [["unknowns"], "chk_help_unknowns"],
  [["incomplete", "not_uploaded"], "chk_help_process"],
];

/** Most days one person can work in a month. */
const DAYS_IN_MONTH = 31;

/** Rules from the LIRP analysis notebook (07.12.26), exact so they raise no
 *  false alarms. "Missing" and "farm loss" wait until the step they depend on
 *  is marked complete, so a household still being captured isn't flagged. */
function recordChecks(rec: HouseholdRecord, s: CompareSummary): CheckReason[] {
  const r: CheckReason[] = [];
  const done = rec.meta.completedSteps ?? [];
  const profileDone = done.includes("profile");
  const revenuesDone = done.includes("revenues");
  if (profileDone && !(s.cocoaArea > 0)) r.push("no_area");
  if (revenuesDone && !(s.cocoaVolume > 0)) r.push("no_sales");
  if (imsComparisons(rec).some((c) => c.over)) r.push("area_ims");
  if (belowOfficialMonths(rec).length) r.push("below_official");
  if (revenuesDone && isFinite(s.netFarm) && s.netFarm < 0) r.push("farm_loss");
  const labour = labourProblems(rec);
  if (labour.length) r.push("labour");
  if (BLANK_TABS.some((tab) => done.includes(tab) && blankFields(rec, tab).length)) r.push("blanks");
  if (done.includes("costs") && missingCostParts(rec).length) r.push("cocoa_costs");
  // Household days without members is already the labour check.
  if (profileDone && calcProfile(rec.profile).workingCount === 0 && !labour.some((p) => p.kind === "no_workers")) r.push("no_members");
  if (done.includes("expenditures") && !(foodSpending(rec) > 0)) r.push("no_food");
  if (imsCocoaOverFarm(rec)) r.push("ims_sum");
  if (done.includes("costs") && sharecropProblems(rec).length) r.push("sharecrop");
  if (revenuesDone && salesVolumeProblems(rec).length) r.push("sales_volume");
  return r;
}

/** Steps whose blank answers are checked (entryChecks.ts). */
const BLANK_TABS = ["profile", "revenues", "costs"];

/** One reason the labour days don't add up, for the step-check message. */
export type LabourProblem =
  | { kind: "family_cocoa" | "hired_cocoa"; month: string; cocoa: number; all: number }
  | { kind: "family_cap"; month: string; days: number; cap: number }
  | { kind: "no_workers"; days: number }
  | { kind: "no_family_days"; workers: number };

/** Labour: cocoa days within all days, family days within what the working
 *  members can do, and family days only when someone works on the farm.
 *  Available family labour per month = the working members' % time on the
 *  farm x 31 days (JB 07.12.26, option A). Without any % time entered, the
 *  members count is the limit. */
export function labourProblems(rec: HouseholdRecord): LabourProblem[] {
  const done = rec.meta.completedSteps ?? [];
  const { workingCount: workers, fte } = calcProfile(rec.profile);
  const cap = Math.ceil((fte > 0 ? fte : workers) * DAYS_IN_MONTH);
  const rows = rec.labour ?? [];
  const out: LabourProblem[] = [];
  rows.forEach((m) => {
    if (num(m.hhDaysCocoa) > num(m.hhDays)) out.push({ kind: "family_cocoa", month: m.month, cocoa: num(m.hhDaysCocoa), all: num(m.hhDays) });
    if (num(m.hiredDaysCocoa) > num(m.hiredDays)) out.push({ kind: "hired_cocoa", month: m.month, cocoa: num(m.hiredDaysCocoa), all: num(m.hiredDays) });
    if (cap > 0 && num(m.hhDays) > cap) out.push({ kind: "family_cap", month: m.month, days: num(m.hhDays), cap });
  });
  const familyDays = rows.reduce((t, m) => t + num(m.hhDays), 0);
  if (done.includes("profile") && workers === 0 && familyDays > 0) out.push({ kind: "no_workers", days: familyDays });
  if (done.includes("labour") && workers > 0 && familyDays === 0) out.push({ kind: "no_family_days", workers });
  return out;
}

/** Far from the middle of comparable households: above 3x or below a third
 *  of the median, among at least 5 households with the same units. */
const FAR = 3;
const MIN_GROUP = 5;

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

type Pick = (s: CompareSummary) => number;
type Group = (s: CompareSummary) => string;
/** The values compared for "unusual" and how households are grouped. */
export const UNUSUAL: Record<"yield" | "price" | "cost", [Pick, Group]> = {
  yield: [(s) => s.yieldPerArea, (s) => s.areaUnit + "|" + s.volumeUnit],
  price: [(s) => s.pricePerKg, (s) => s.currency],
  cost: [(s) => s.costPerKg, (s) => s.currency],
};

/** Median and count per group, only for groups of at least MIN_GROUP. */
function groupMedians(list: CompareSummary[], pick: Pick, group: Group): Map<string, { median: number; n: number }> {
  const groups = new Map<string, number[]>();
  list.forEach((s) => {
    const v = pick(s);
    if (isFinite(v) && v > 0) groups.set(group(s), [...(groups.get(group(s)) ?? []), v]);
  });
  return new Map([...groups].filter(([, v]) => v.length >= MIN_GROUP).map(([k, v]) => [k, { median: median(v), n: v.length }]));
}

/** The household's value against the middle value it was compared with. */
export function peerMedian(kind: keyof typeof UNUSUAL, list: CompareSummary[], s: CompareSummary): { value: number; median: number; n: number } | null {
  const [pick, group] = UNUSUAL[kind];
  const m = groupMedians(list, pick, group).get(group(s));
  return m ? { value: pick(s), ...m } : null;
}

function farFromMiddle(list: CompareSummary[], pick: Pick, group: Group) {
  const med = groupMedians(list, pick, group);
  return (s: CompareSummary) => {
    const m = med.get(group(s))?.median;
    const v = pick(s);
    return m != null && isFinite(v) && v > 0 && (v > m * FAR || v < m / FAR);
  };
}

/** Reasons per household id, for every household on the device (so a filter
 *  doesn't change what counts as unusual). */
export function checkReasons(
  summaries: CompareSummary[],
  records: Record<string, HouseholdRecord>,
  pending: Set<string> | null
): Map<string, CheckReason[]> {
  const oddYield = farFromMiddle(summaries, ...UNUSUAL.yield);
  const oddPrice = farFromMiddle(summaries, ...UNUSUAL.price);
  const oddCost = farFromMiddle(summaries, ...UNUSUAL.cost);
  const out = new Map<string, CheckReason[]>();
  summaries.forEach((s) => {
    const rec = records[s.id];
    const r: CheckReason[] = [];
    if (rec) {
      const p = recordProgress(rec);
      if (p.done < p.total) r.push("incomplete");
      if ((rec.meta.unknownFields ?? []).length) r.push("unknowns");
    }
    if (pending?.has(s.id)) r.push("not_uploaded");
    if (isFinite(s.netCocoa) && s.netCocoa < 0) r.push("loss");
    if (rec) r.push(...recordChecks(rec, s));
    if (oddYield(s)) r.push("yield");
    if (oddPrice(s)) r.push("price");
    if (oddCost(s)) r.push("cost");
    out.set(s.id, r);
  });
  return out;
}

/** Ids of households that are consented and changed since their last upload.
 *  null when no server is configured (then "not uploaded" means nothing). */
export function usePendingUploads(records: Record<string, HouseholdRecord>): Set<string> | null {
  const [pending, setPending] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!syncConfigured()) return;
    let live = true;
    syncStatus(records)
      .then((st) => live && setPending(new Set(st.pending.map((r) => r.meta.id))))
      .catch(() => live && setPending(null));
    return () => {
      live = false;
    };
  }, [records]);
  return pending;
}

/* Checks when a step is marked complete (JB 09.12.26): the same rules as
   Compare, each on the step where its values are entered. A warning, not a
   lock: the coach corrects the data or marks the step complete anyway. */
const STEP_CHECKS: Record<string, CheckReason[]> = {
  profile: ["no_area", "no_members", "area_ims", "ims_sum", "labour"],
  revenues: ["no_sales", "sales_volume", "below_official", "price", "yield", "farm_loss"],
  costs: ["cocoa_costs", "sharecrop", "loss", "cost"],
  labour: ["labour"],
  expenditures: ["no_food"],
};

export interface StepIssue {
  reason: CheckReason;
  /** Every household on the device as checked (for "unusual" medians). */
  summaries: CompareSummary[];
  /** This household, as if the step were complete. */
  summary: CompareSummary;
  /** Answers marked "doesn't know" on this step (reason "unknowns"). */
  unknownPaths?: string[];
  /** Blank answers on this step (reason "blanks"), first path per row. */
  blankPaths?: string[];
}

/** What to check on a step before it is marked complete. Runs as if the step
 *  were already complete, since some rules wait for that. Unusual values are
 *  measured against every household on the device. */
export function stepIssues(tab: string, rec: HouseholdRecord, records: Record<string, HouseholdRecord>): StepIssue[] {
  return issuesWith(tab, rec, records, otherSummaries(rec, records));
}

/** Summaries of every other household on the device (the same for each step). */
function otherSummaries(rec: HouseholdRecord, records: Record<string, HouseholdRecord>): CompareSummary[] {
  return Object.values(records).filter((r) => r.meta.id !== rec.meta.id).map(compareSummary);
}

export type StepCounts = Record<string, { n: number; severe: boolean }>;

/** Checks per step of the open household, for the rail and the phone step strip. */
export function useStepIssueCounts(record: HouseholdRecord | null, records: Record<string, HouseholdRecord>, tabs: readonly string[]): StepCounts {
  return useMemo(() => (record ? stepIssueCounts(record, records, tabs) : {}), [record, records, tabs]);
}

/** Number of checks found per step, and whether one is data to correct (rail). */
export function stepIssueCounts(rec: HouseholdRecord, records: Record<string, HouseholdRecord>, tabs: readonly string[]): StepCounts {
  const others = otherSummaries(rec, records);
  return Object.fromEntries(
    tabs.map((tab) => {
      const list = issuesWith(tab, rec, records, others);
      return [tab, { n: list.length, severe: list.some((i) => SEVERE_CHECKS.has(i.reason)) }];
    })
  );
}

function issuesWith(tab: string, rec: HouseholdRecord, records: Record<string, HouseholdRecord>, others: CompareSummary[]): StepIssue[] {
  const done = rec.meta.completedSteps ?? [];
  const asDone: HouseholdRecord = { ...rec, meta: { ...rec.meta, completedSteps: done.includes(tab) ? done : [...done, tab] } };
  const all = { ...records, [rec.meta.id]: asDone };
  const own = STEP_CHECKS[tab] ?? [];
  const confirmed = validConfirmations(asDone);
  const summary = compareSummary(asDone);
  const summaries = [...others, summary];
  const found = checkReasons(summaries, all, null).get(rec.meta.id) ?? [];
  const out: StepIssue[] = found.filter((r) => r !== "blanks" && own.includes(r) && !confirmed.has(r)).map((reason) => ({ reason, summaries, summary }));
  // Blanks are listed for this step only, not for every completed step.
  const blanks = blankFields(rec, tab);
  if (blanks.length) out.push({ reason: "blanks", summaries, summary, blankPaths: blanks.map((b) => b.path) });
  const unknownPaths = (rec.meta.unknownFields ?? []).filter((p) => p.startsWith(tab + "."));
  if (unknownPaths.length) out.push({ reason: "unknowns", summaries, summary, unknownPaths });
  return out;
}
