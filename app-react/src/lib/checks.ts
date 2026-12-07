/* checks.ts
   "Needs checking" reasons for the Compare screen (07.12.26, critique 3:
   Compare is the coach's data-quality tool first). Display only: nothing is
   saved, no field or calculation changes. The limits are placeholders until
   the validation proposal is decided. */

import { useEffect, useState } from "react";
import type { HouseholdRecord } from "./dataModel";
import type { CompareSummary } from "./compare";
import { recordProgress } from "./recordProgress";
import { syncConfigured, syncStatus } from "./sync";

/** Reasons about how the record was captured: shown as chips, but they don't
 *  put a household on the Needs checking list (JB 07.12.26: with real data
 *  almost every household was listed for "Steps not complete"). */
export const PROCESS_REASONS: ReadonlySet<CheckReason> = new Set<CheckReason>(["incomplete", "not_uploaded"]);

export type CheckReason = "incomplete" | "not_uploaded" | "unknowns" | "loss" | "yield" | "price" | "cost";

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
