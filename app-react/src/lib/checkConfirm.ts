/* checkConfirm.ts
   Checks confirmed with the farmer (JB 09.12.26). A coach who verified that a
   flagged value is correct, e.g. a price really paid below the official price,
   confirms it with a note; the check then leaves "Needs checking". Stored in
   meta.confirmedChecks with the values the check looked at ("evidence"): when
   those change, the confirmation no longer counts and the check returns.
   Some confirmed checks are a matter for compliance, not data capture
   (COMPLIANCE_CHECKS); the CSV and the server carry them as compliance_flags.
   Uses only the record itself, so the CSV can compute it per household. */

import type { ConfirmedCheck, HouseholdRecord } from "./dataModel";
import { compareSummary, type CompareSummary } from "./compare";
import { calcProfile, num } from "./calc";
import { isKg, officialPrice } from "./officialPrices";

/** Confirmed as correct, these still need follow-up by compliance. */
export const COMPLIANCE_CHECKS: ReadonlySet<string> = new Set(["below_official"]);

/** Months with cocoa sold below the government farmgate price, as
 *  "month:price" (empty when none or no official price applies). */
export function belowOfficialMonths(rec: HouseholdRecord): string[] {
  if (!isKg(rec.meta.volumeUnit)) return [];
  return (rec.revenues.cocoaSales ?? [])
    .filter((m) => {
      const ref = officialPrice(rec.meta.currencyUnit, rec.meta.season, m.month);
      const p = num(m.price);
      return ref != null && num(m.volume) > 0 && p > 0 && p < ref;
    })
    .map((m) => `${m.month}:${num(m.price)}`);
}

const fixed = (v: number) => (isFinite(v) ? v.toFixed(2) : "");

/** The values a check looks at, as one string. Only the household's own
 *  values, never the median of the others: a confirmation stays valid when
 *  other households are added. */
export function checkEvidence(check: string, rec: HouseholdRecord, s: CompareSummary): string {
  switch (check) {
    case "unknowns":
      return [...(rec.meta.unknownFields ?? [])].sort().join(";");
    case "below_official":
      return belowOfficialMonths(rec).join(";");
    case "loss":
      return fixed(s.netCocoa);
    case "farm_loss":
      return fixed(s.netFarm);
    case "no_area":
      return fixed(s.cocoaArea);
    case "no_sales":
      return fixed(s.cocoaVolume);
    case "yield":
      return fixed(s.yieldPerArea) + s.areaUnit + s.volumeUnit;
    case "price":
      return fixed(s.pricePerKg) + s.currency;
    case "cost":
      return fixed(s.costPerKg) + s.currency;
    case "labour": {
      const { workingCount, fte } = calcProfile(rec.profile);
      const days = (rec.labour ?? []).map((m) => [m.hhDays, m.hhDaysCocoa, m.hiredDays, m.hiredDaysCocoa].map(num).join(","));
      return `${workingCount}|${fixed(fte)}|${days.join(";")}`;
    }
    default:
      return "";
  }
}

/** Confirmations that still match the record's values, by check. */
export function validConfirmations(rec: HouseholdRecord, s: CompareSummary = compareSummary(rec)): Map<string, ConfirmedCheck> {
  const out = new Map<string, ConfirmedCheck>();
  (rec.meta.confirmedChecks ?? []).forEach((c) => {
    if (c.evidence === checkEvidence(c.check, rec, s)) out.set(c.check, c);
  });
  return out;
}
