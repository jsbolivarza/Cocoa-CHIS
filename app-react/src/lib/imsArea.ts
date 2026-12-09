/* imsArea.ts
   Farmer-reported area (sum of the plots on Profile) against the area in the
   cooperative's IMS, for the cocoa area and the whole farm. Limits from the
   validation proposal (placeholders): 10 % when the IMS figure and every
   plot it is compared with were measured, 25 % when any of them is an
   estimate. Used by the Profile callouts and by the checks (JB 09.12.26). */

import type { HouseholdRecord } from "./dataModel";
import { calcProfile, num } from "./calc";

export interface ImsComparison {
  which: "cocoa" | "farm";
  /** Record path of the IMS figure, for "Go to field". */
  path: string;
  farmer: number;
  ims: number;
  /** (farmer - IMS) / IMS, e.g. 0.3 = farmer reports 30 % more. */
  share: number;
  measured: boolean;
  limit: number;
  over: boolean;
}

export function imsComparisons(rec: HouseholdRecord): ImsComparison[] {
  const p = rec.profile;
  const res = calcProfile(p);
  const unknown = new Set(rec.meta.unknownFields || []);
  const plotsMeasured = (rows: typeof p.plots) => rows.every((r) => r.area === "" || r.measured === "measured");
  const cocoaPlots = (p.plots || []).filter((r) => r.crop === "cocoa" || r.crop === "cocoa_intercropped");
  const sides = [
    { which: "cocoa" as const, path: "profile.cocoaAreaIms", farmer: res.totalCocoaArea, raw: p.cocoaAreaIms, measured: p.cocoaAreaImsMeasured === "measured" && plotsMeasured(cocoaPlots) },
    { which: "farm" as const, path: "profile.totalFarmAreaIms", farmer: res.totalFarmAreaFarmer, raw: p.totalFarmAreaIms, measured: p.totalFarmAreaImsMeasured === "measured" && plotsMeasured(p.plots || []) },
  ];
  const out: ImsComparison[] = [];
  sides.forEach(({ which, path, farmer, raw, measured }) => {
    if (unknown.has(path) || raw === "" || raw == null) return;
    const ims = num(raw);
    if (!ims || !farmer) return;
    const share = (farmer - ims) / ims;
    const limit = measured ? 0.1 : 0.25;
    out.push({ which, path, farmer, ims, share, measured, limit, over: Math.abs(share) > limit });
  });
  return out;
}
