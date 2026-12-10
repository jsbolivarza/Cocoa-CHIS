/* entryChecks.ts
   Entry checks from the LIRP 2025-26 data check
   (analysis/DATA_CONTROLS_from_LIRP_2025-26.md, JB 10.12.26): blank answers,
   values that must be above 0, and answers that must agree with each other.
   The workbooks had none of these, so the problems were found only after
   collection. Shown as step checks and Compare chips (checks.ts), never as a
   lock. No fixed value ranges (JB 10.12.26: a bad season moves every value). */

import type { HouseholdRecord, TableRow } from "./dataModel";
import { TABLE_SCHEMAS } from "./dataModel";
import { calcCosts, calcMonthlySales, calcProfile, num } from "./calc";

/** The tables of each step, the heading they show under, and the yes/no
 *  answer that opens them on Revenues (a closed section is not asked). */
const STEP_TABLES: Record<string, { key: string; path: string; heading: string; open?: keyof HouseholdRecord["revenues"]["has"] }[]> = {
  profile: [
    { key: "plots", path: "profile.plots", heading: "farm_distribution_heading" },
    { key: "householdWorking", path: "profile.householdWorking", heading: "hh_working_heading" },
    { key: "householdNotWorking", path: "profile.householdNotWorking", heading: "hh_not_working_heading" },
  ],
  revenues: [
    { key: "cocoaOtherIncome", path: "revenues.cocoaOtherIncome", heading: "rev_cocoa_other_heading" },
    { key: "coffeeOtherIncome", path: "revenues.coffeeOtherIncome", heading: "rev_coffee_other_heading", open: "coffee" },
    { key: "otherCashCrops", path: "revenues.otherCashCrops", heading: "rev_cash_crops_heading", open: "otherCashCrops" },
    { key: "stapleCrops", path: "revenues.stapleCrops", heading: "rev_staple_heading", open: "stapleCrops" },
    { key: "otherFoodCrops", path: "revenues.otherFoodCrops", heading: "rev_other_food_heading", open: "otherFoodCrops" },
    { key: "livestock", path: "revenues.livestock", heading: "rev_livestock_heading", open: "livestock" },
    { key: "otherIncome", path: "revenues.otherIncome", heading: "rev_other_income_heading", open: "otherIncome" },
  ],
  costs: [
    { key: "agriInputs", path: "costs.agriInputs", heading: "cost_inputs_heading" },
    { key: "tools", path: "costs.tools", heading: "cost_tools_heading" },
    { key: "otherCosts", path: "costs.otherCosts", heading: "cost_other_heading" },
    { key: "sharecropPayments", path: "costs.sharecropPayments", heading: "cost_sharecrop_heading" },
  ],
};

/** Single answers every household gives (DATA_CONTROLS section 2). */
const STEP_FIELDS: Record<string, { path: string; label: string }[]> = {
  profile: [{ path: "profile.cocoaVolumeProduced", label: "cocoa_volume_produced" }],
};

const filled = (v: unknown) => v !== "" && v != null && v !== false;

function valueAt(rec: HouseholdRecord, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o == null ? o : (o as Record<string, unknown>)[k]), rec);
}

/** A blank answer: where it is, for the message and "Go to field". */
export interface BlankGroup {
  /** i18n key of the table heading or the field label. */
  heading: string;
  /** Row number as the coach sees it (1, 2, ...); 0 for a single field. */
  row: number;
  /** i18n keys of the blank columns. */
  cols: string[];
  /** Record path of the first blank. */
  path: string;
}

/** Blank answers on a step (DATA_CONTROLS section 1): in a table row that
 *  has been started, every column that is not optional; plus the single
 *  answers above. A blank is not a 0: the coach types 0 for "none", or marks
 *  "Doesn't know". Rows not started are not counted (tables start with one
 *  empty row). */
export function blankFields(rec: HouseholdRecord, tab: string): BlankGroup[] {
  const unknown = new Set(rec.meta.unknownFields ?? []);
  const out: BlankGroup[] = [];
  (STEP_FIELDS[tab] ?? []).forEach((f) => {
    if (!filled(valueAt(rec, f.path)) && !unknown.has(f.path)) out.push({ heading: f.label, row: 0, cols: [], path: f.path });
  });
  (STEP_TABLES[tab] ?? []).forEach((tb) => {
    if (tb.open && !rec.revenues?.has?.[tb.open]) return;
    const cols = TABLE_SCHEMAS[tb.key].columns.filter((c) => c.type !== "index");
    const rows = (valueAt(rec, tb.path) as TableRow[] | undefined) ?? [];
    rows.forEach((row, i) => {
      if (!cols.some((c) => filled(row[c.key]))) return;
      const blank = cols.filter(
        (c) => !c.optional && c.type !== "text" && !filled(row[c.key]) && !unknown.has(`${tb.path}.${i}.${c.key}`)
      );
      if (blank.length)
        out.push({ heading: tb.heading, row: i + 1, cols: blank.map((c) => c.labelKey), path: `${tb.path}.${i}.${blank[0].key}` });
    });
  });
  return out;
}

/** Cocoa cost parts that are 0 or blank (DATA_CONTROLS section 2: inputs,
 *  tools and other costs; every cocoa farm has some of each). */
export function missingCostParts(rec: HouseholdRecord): string[] {
  const c = calcCosts(rec.costs);
  const parts: [number, string][] = [
    [c.inputs.totalCocoa, "cost_inputs_heading"],
    [c.tools.totalDepreciatedCocoa, "cost_tools_heading"],
    [c.other.totalCocoa, "cost_other_heading"],
  ];
  return parts.filter(([v]) => !(v > 0)).map(([, k]) => k);
}

/** Sharecropping: a sharecropped cocoa plot needs a payment, and a payment
 *  to a sharecropper needs a sharecropped plot (DATA_CONTROLS section 3).
 *  Payments to a caretaker or land owner are not checked: they can exist
 *  without sharecropping. */
export type SharecropProblem = { kind: "area_no_payment"; area: number } | { kind: "payment_no_area"; paid: number };
export function sharecropProblems(rec: HouseholdRecord): SharecropProblem[] {
  const { cocoaAreaSharecropped } = calcProfile(rec.profile);
  const pays = rec.costs.sharecropPayments ?? [];
  const paidCocoa = calcCosts(rec.costs).sharecrop.totalCocoa;
  const toSharecropper = pays.filter((r) => r.paymentType === "sharecropper").reduce((t, r) => t + num(r.costOrValue), 0);
  const sharecroppedPlots = (rec.profile.plots ?? []).some((p) => String(p.landArrangement || "").includes("sharecropper"));
  const out: SharecropProblem[] = [];
  if (cocoaAreaSharecropped > 0 && !(paidCocoa > 0)) out.push({ kind: "area_no_payment", area: cocoaAreaSharecropped });
  if (toSharecropper > 0 && !sharecroppedPlots) out.push({ kind: "payment_no_area", paid: toSharecropper });
  return out;
}

/** Cocoa volumes: sold to the cooperative within all sales, and all sales
 *  within the volume produced (DATA_CONTROLS section 3). The second can be
 *  real (stock from the season before), so both are checked with the farmer. */
export type SalesProblem = { kind: "coop_over_sold"; coop: number; sold: number } | { kind: "sold_over_produced"; sold: number; produced: number };
export function salesVolumeProblems(rec: HouseholdRecord): SalesProblem[] {
  const sold = calcMonthlySales(rec.revenues.cocoaSales ?? []).totalVolume;
  const coop = num(rec.profile.cocoaVolumeSoldCoop);
  const produced = num(rec.profile.cocoaVolumeProduced);
  const out: SalesProblem[] = [];
  if (sold > 0 && coop > sold) out.push({ kind: "coop_over_sold", coop, sold });
  if (produced > 0 && sold > produced) out.push({ kind: "sold_over_produced", sold, produced });
  return out;
}

/** The IMS cocoa area is part of the IMS total farm area. */
export function imsCocoaOverFarm(rec: HouseholdRecord): { cocoa: number; farm: number } | null {
  const cocoa = num(rec.profile.cocoaAreaIms);
  const farm = num(rec.profile.totalFarmAreaIms);
  return cocoa > 0 && farm > 0 && cocoa > farm ? { cocoa, farm } : null;
}

/** Total food spending over the four quarters (DATA_CONTROLS section 2). */
export function foodSpending(rec: HouseholdRecord): number {
  const f = rec.expenditures?.food;
  return f ? num(f.q1) + num(f.q2) + num(f.q3) + num(f.q4) : 0;
}
