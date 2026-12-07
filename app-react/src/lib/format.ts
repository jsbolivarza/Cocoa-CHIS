/* format.ts
   Ported from fmt() in docs/js/app.js. */

export function fmt(n: unknown): string {
  if (typeof n !== "number" || isNaN(n)) return "0";
  const rounded = Math.round(n * 100) / 100;
  return rounded.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/** Fixed number of decimals, so a column never mixes 2.5 and 3.42. */
export function fmtDec(n: number, decimals: number): string {
  return n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Decimals for a column of values (JB 07.12.26): amounts of money in whole
 *  units; other values by the size of the typical (median) value: 100 and
 *  more none (yield 636, price 2,166 XOF/kg), 10 to 100 one (45.3 GHS/kg),
 *  below 10 two (2.50 ha). Display only. */
export function columnDecimals(values: number[], money: boolean): number {
  if (money) return 0;
  const a = values.filter((v) => isFinite(v)).map(Math.abs).sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = a[a.length >> 1];
  return m >= 100 ? 0 : m >= 10 ? 1 : 2;
}

/** Display rule (design review 20.11.26): amounts of money in whole units
 *  (87,035 next to 49,256.45 looked like an error); everything else keeps
 *  up to 2 decimals (2.42 hectare, 8.71 XOF/kg). Display only: calc.ts,
 *  the CSV and the upload keep full precision. `isMoney` = the unit is the
 *  record's currency on its own (per-kg units contain "/"). */
export function fmtUnit(n: unknown, unit: string | undefined, currency: string | undefined): string {
  const isMoney = !!unit && !!currency && unit.trim().toUpperCase() === currency.trim().toUpperCase();
  if (isMoney && typeof n === "number" && isFinite(n)) return Math.round(n).toLocaleString();
  return fmt(n);
}
