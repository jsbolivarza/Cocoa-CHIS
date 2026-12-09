/* checks.ts
   "Needs checking" reasons for the Compare screen (07.12.26, critique 3:
   Compare is the coach's data-quality tool first). No field or calculation
   changes; a check confirmed with the farmer (checkConfirm.ts) leaves the
   list. The limits are placeholders until the validation proposal is
   decided. */

import { useEffect, useState } from "react";
import type { HouseholdRecord } from "./dataModel";
import { compareSummary, type CompareSummary } from "./compare";
import { recordProgress } from "./recordProgress";
import { syncConfigured, syncStatus } from "./sync";
import { calcProfile, num } from "./calc";
import { belowOfficialMonths, validConfirmations } from "./checkConfirm";

/** Reasons about how the record was captured: shown as chips, but they don't
 *  put a household on the Needs checking list (JB 07.12.26: with real data
 *  almost every household was listed for "Steps not complete"). */
export const PROCESS_REASONS: ReadonlySet<CheckReason> = new Set<CheckReason>(["incomplete", "not_uploaded"]);

export type CheckReason =
  | "incomplete" | "not_uploaded" | "unknowns"
  | "no_area" | "no_sales" | "below_official" | "farm_loss" | "loss" | "labour"
  | "yield" | "price" | "cost";

/** Rows of the "What the checks mean" box: chips and their explanation. */
export const CHECK_INFO: [CheckReason[], string][] = [
  [["loss", "farm_loss"], "chk_help_loss"],
  [["no_area", "no_sales"], "chk_help_missing"],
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
  if (belowOfficialMonths(rec).length) r.push("below_official");
  if (revenuesDone && isFinite(s.netFarm) && s.netFarm < 0) r.push("farm_loss");
  // Labour: cocoa days within all days, family days within what the working
  // members can do, and family days only when someone works on the farm.
  // Available family labour per month = the working members' % time on the
  // farm x 31 days (JB 07.12.26, option A). Without any % time entered, the
  // members count is the limit.
  const { workingCount: workers, fte } = calcProfile(rec.profile);
  const monthCap = Math.ceil((fte > 0 ? fte : workers) * DAYS_IN_MONTH);
  const rows = rec.labour ?? [];
  const familyDays = rows.reduce((t, m) => t + num(m.hhDays), 0);
  const labourOdd =
    rows.some(
      (m) =>
        num(m.hhDaysCocoa) > num(m.hhDays) ||
        num(m.hiredDaysCocoa) > num(m.hiredDays) ||
        (monthCap > 0 && num(m.hhDays) > monthCap)
    ) ||
    (profileDone && workers === 0 && familyDays > 0) ||
    (done.includes("labour") && workers > 0 && familyDays === 0);
  if (labourOdd) r.push("labour");
  return r;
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

function farFromMiddle(list: CompareSummary[], pick: (s: CompareSummary) => number, group: (s: CompareSummary) => string) {
  const groups = new Map<string, number[]>();
  list.forEach((s) => {
    const v = pick(s);
    if (isFinite(v) && v > 0) groups.set(group(s), [...(groups.get(group(s)) ?? []), v]);
  });
  const med = new Map([...groups].filter(([, v]) => v.length >= MIN_GROUP).map(([k, v]) => [k, median(v)]));
  return (s: CompareSummary) => {
    const m = med.get(group(s));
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
  const oddYield = farFromMiddle(summaries, (s) => s.yieldPerArea, (s) => s.areaUnit + "|" + s.volumeUnit);
  const oddPrice = farFromMiddle(summaries, (s) => s.pricePerKg, (s) => s.currency);
  const oddCost = farFromMiddle(summaries, (s) => s.costPerKg, (s) => s.currency);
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
  profile: ["no_area", "labour"],
  revenues: ["no_sales", "below_official", "price", "yield", "farm_loss"],
  costs: ["loss", "cost"],
  labour: ["labour"],
};

export interface StepIssue {
  reason: CheckReason;
  /** Answers marked "doesn't know" on this step (reason "unknowns"). */
  unknownPaths?: string[];
}

/** What to check on a step before it is marked complete. Runs as if the step
 *  were already complete, since some rules wait for that. Unusual values are
 *  measured against every household on the device. */
export function stepIssues(tab: string, rec: HouseholdRecord, records: Record<string, HouseholdRecord>): StepIssue[] {
  const done = rec.meta.completedSteps ?? [];
  const asDone: HouseholdRecord = { ...rec, meta: { ...rec.meta, completedSteps: done.includes(tab) ? done : [...done, tab] } };
  const all = { ...records, [rec.meta.id]: asDone };
  const own = STEP_CHECKS[tab] ?? [];
  const confirmed = validConfirmations(asDone);
  const found = checkReasons(Object.values(all).map(compareSummary), all, null).get(rec.meta.id) ?? [];
  const out: StepIssue[] = found.filter((r) => own.includes(r) && !confirmed.has(r)).map((reason) => ({ reason }));
  const unknownPaths = (rec.meta.unknownFields ?? []).filter((p) => p.startsWith(tab + "."));
  if (unknownPaths.length) out.push({ reason: "unknowns", unknownPaths });
  return out;
}
