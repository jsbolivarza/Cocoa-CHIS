/* checkConfirm.ts
   Checks confirmed with the farmer (JB 09.12.26). Only a price paid below the
   official farmgate price can be confirmed: when it is correct, it is not a
   data issue but a matter for compliance. Every other check is a possible
   data issue and stays on "Needs checking" until the data is corrected.
   Stored in meta.confirmedChecks with the values the check looked at
   ("evidence"): when those change, the confirmation no longer counts and the
   check returns. Uses only the record itself, so the CSV can compute it. */

import type { ConfirmedCheck, HouseholdRecord } from "./dataModel";
import { isKg, officialPrice } from "./officialPrices";
import { num } from "./calc";

/** The only checks a coach can confirm; confirmed, they go to compliance. */
export const COMPLIANCE_CHECKS: ReadonlySet<string> = new Set(["below_official"]);

export interface BelowOfficialRow {
  /** Row index in revenues.cocoaSales. */
  idx: number;
  month: string;
  price: number;
  official: number;
}

/** Months with cocoa sold below the government farmgate price (empty when
 *  none or no official price applies). */
export function belowOfficialRows(rec: HouseholdRecord): BelowOfficialRow[] {
  if (!isKg(rec.meta.volumeUnit)) return [];
  const out: BelowOfficialRow[] = [];
  (rec.revenues.cocoaSales ?? []).forEach((m, idx) => {
    const ref = officialPrice(rec.meta.currencyUnit, rec.meta.season, m.month);
    const p = num(m.price);
    if (ref != null && num(m.volume) > 0 && p > 0 && p < ref) out.push({ idx, month: m.month, price: p, official: ref });
  });
  return out;
}

/** The same months as "month:price". */
export function belowOfficialMonths(rec: HouseholdRecord): string[] {
  return belowOfficialRows(rec).map((r) => `${r.month}:${r.price}`);
}

/** The values a check looks at, as one string ("" for checks that can't be
 *  confirmed). */
export function checkEvidence(check: string, rec: HouseholdRecord): string {
  return check === "below_official" ? belowOfficialMonths(rec).join(";") : "";
}

/** Confirmations that still match the record's values, by check. */
export function validConfirmations(rec: HouseholdRecord): Map<string, ConfirmedCheck> {
  const out = new Map<string, ConfirmedCheck>();
  (rec.meta.confirmedChecks ?? []).forEach((c) => {
    if (COMPLIANCE_CHECKS.has(c.check) && c.evidence === checkEvidence(c.check, rec)) out.set(c.check, c);
  });
  return out;
}
