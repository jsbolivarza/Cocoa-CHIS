/* officialPrices.ts
   Government guaranteed farmgate price of cocoa per kg, by currency, season
   and month of sale (07.12.26, from the LIRP analysis notebook). Used only by
   the "Price below official price" check in checks.ts; nothing is saved.

   Côte d'Ivoire 2025/2026 (Conseil du Café-Cacao): main crop 2,800 XOF/kg
   (October to February), mid crop 1,200 XOF/kg (opened 04.03.26; March
   counts as mid crop because the app does not record the day of sale).
   Ghana: not filled in yet (JB to confirm the GHS prices per season). */

type MonthPrices = Record<string, number>;

const main = (p: number) => ({ oct: p, nov: p, dec: p, jan: p, feb: p });
const mid = (p: number) => ({ mar: p, apr: p, may: p, jun: p, jul: p, aug: p, sep: p });

const PRICES: Record<string, Record<string, MonthPrices>> = {
  XOF: {
    "2025/2026": { ...main(2800), ...mid(1200) },
  },
};

/** The record's free-text currency as a code: "FCFA", "F CFA", "CFA" -> XOF. */
export function currencyCode(text: string): string {
  const s = (text || "").toUpperCase().replace(/[^A-Z]/g, "");
  if (s === "XOF" || s === "FCFA" || s === "CFA" || s === "CFAF" || s === "CFAFRANC" || s === "FRANCCFA") return "XOF";
  if (s === "GHS" || s === "GHC" || s === "CEDI" || s === "CEDIS" || s === "GHANACEDI") return "GHS";
  return s;
}

/** True when the record's free-text volume unit means kilograms. */
export function isKg(text: string): boolean {
  return ["KG", "KGS", "KILO", "KILOS", "KILOGRAM", "KILOGRAMS", "KILOGRAMME", "KILOGRAMMES"].includes(
    (text || "").toUpperCase().replace(/[^A-Z]/g, "")
  );
}

/** Official price for that month, or null when none is known. */
export function officialPrice(currency: string, season: string, month: string): number | null {
  return PRICES[currencyCode(currency)]?.[season]?.[month] ?? null;
}
