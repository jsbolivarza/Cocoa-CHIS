/* compare.ts
   Ported from currencyKey()/compareSummary() in docs/js/app.js. Reduces one
   full record down to the handful of figures the Compare screen's table and
   chart actually need. */

import type { HouseholdRecord } from "./dataModel";
import { calcResults } from "./calc";

export function currencyKey(rec: HouseholdRecord): string {
  return String(rec.meta.currencyUnit || "").trim().toUpperCase();
}

export interface CompareSummary {
  id: string;
  farmerId: string;
  season: string;
  createdAt: string;
  producer: string;
  coop: string;
  village: string;
  programme: string;
  currency: string;
  areaUnit: string;
  volumeUnit: string;
  cocoaArea: number;
  yieldPerArea: number;
  costPerKg: number;
  pricePerKg: number;
  cocoaRevenue: number;
  /** Other cocoa-related income (Fairtrade Premium, LIRP / FMP differentials,
   *  other premiums): part of cocoaRevenue and so of net cocoa income. */
  cocoaOtherIncome: number;
  netCocoa: number;
  /** Cocoa volume as the yield uses it: sold + paid in kind to sharecroppers
   *  (LIRP "total cocoa volume", A). */
  cocoaVolume: number;
  /** Total cocoa cost of production (LIRP B). */
  cocoaCost: number;
  /** Household labour days on cocoa as % of all household labour days
   *  (the LIRP labour share); null without household days. */
  labourShare: number | null;
  /** Cocoa revenue (sales + premiums / other cocoa income) as % of total
   *  farm revenue, which includes the value of food crops and livestock.
   *  Revenue rather than net income, so a loss cannot push it below 0 or
   *  above 100 %. null without farm revenue. */
  cocoaIncomeShare: number | null;
  netFarm: number;
  expenditure: number;
  members: number;
  /** Household (family) days on cocoa, as on Results. */
  labourDaysHh: number;
  /** Hired days on cocoa. */
  labourDaysHired: number;
  returnOnLabour: number;
  /** What a kilo actually earns after it has been produced. */
  marginPerKg: number | null;
  /** Whether the farm covered what the household spent. */
  gap: number;
  /** Net farm income spread across everyone it has to support. */
  perPerson: number | null;
  producerCode: string;
  /** Typed on Profile, as on the overview's season card; null if blank. */
  volumeProduced: number | null;
  farmgatePrice: number | null;
  cocoaAreaIms: number | null;
}

const typed = (v: unknown): number | null => (v === "" || v == null ? null : Number(v));

export function compareSummary(rec: HouseholdRecord): CompareSummary {
  const r = calcResults(rec);
  const members = r.profile.totalMembers;
  const price = r.revenues.cocoa.avgPrice;
  const costKg = r.costOfProductionPerKg;
  return {
    id: rec.meta.id,
    farmerId: rec.meta.farmerId,
    season: rec.meta.season,
    createdAt: rec.meta.createdAt,
    producer: rec.profile.producerName,
    coop: rec.profile.coopName,
    village: rec.profile.village,
    programme: rec.profile.programme,
    currency: currencyKey(rec),
    areaUnit: rec.meta.areaUnit,
    volumeUnit: rec.meta.volumeUnit,
    cocoaArea: r.profile.totalCocoaArea,
    yieldPerArea: r.cocoaYieldPerArea,
    costPerKg: costKg,
    pricePerKg: price,
    cocoaRevenue: r.revenues.totalCocoaRevenue,
    cocoaOtherIncome: r.revenues.cocoaOtherIncome,
    netCocoa: r.profitCocoa,
    cocoaVolume: r.cocoaVolumeForYield,
    cocoaCost: r.totalCostCocoa,
    labourShare: r.labour.totalHhDays ? (100 * r.labour.totalHhDaysCocoa) / r.labour.totalHhDays : null,
    cocoaIncomeShare: r.totalRevenueFarm ? (100 * r.totalRevenueCocoa) / r.totalRevenueFarm : null,
    netFarm: r.profitFarm,
    expenditure: r.expenditures.total,
    members,
    labourDaysHh: r.labour.totalHhDaysCocoa || 0,
    labourDaysHired: r.labour.totalHiredDaysCocoa || 0,
    returnOnLabour: r.returnOnLabourCocoa,
    marginPerKg: price == null || costKg == null ? null : price - costKg,
    gap: r.profitFarm - (r.expenditures.total || 0),
    perPerson: members > 0 ? r.profitFarm / members : null,
    producerCode: rec.profile.producerCode,
    volumeProduced: typed(rec.profile.cocoaVolumeProduced),
    farmgatePrice: typed(rec.profile.farmgatePriceMain),
    cocoaAreaIms: typed(rec.profile.cocoaAreaIms),
  };
}
