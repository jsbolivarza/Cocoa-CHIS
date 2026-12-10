/* checkMessages.ts
   What a step check says to the coach (JB 09.12.26: the rule descriptions
   were not understandable). Written like the Fairtrade cocoa reports: what
   looks wrong, with this household's own figures and units; why it matters;
   what to do. Texts in i18n.ts (msg_*), with {placeholders}. */

import { t, optLabel, type Lang } from "./i18n";
import type { HouseholdRecord } from "./dataModel";
import { labourProblems, peerMedian, type StepIssue } from "./checks";
import { belowOfficialRows } from "./checkConfirm";
import { currencyCode } from "./officialPrices";
import { imsComparisons } from "./imsArea";
import { blankFields, imsCocoaOverFarm, missingCostParts, salesVolumeProblems, sharecropProblems } from "./entryChecks";

export interface CheckMessage {
  /** What looks wrong, with the household's figures. */
  what: string;
  /** One line per month or per problem, when there are several. */
  lines: string[];
  /** What the coach should do. */
  todo: string;
}

function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
}

/** Whole units from 100 up (XOF 1,758; 597 kg/ha), one decimal below (GHS 45.4). */
function num(n: number): string {
  if (!isFinite(n)) return "–";
  const a = Math.abs(n);
  return n.toLocaleString(undefined, { maximumFractionDigits: a >= 100 ? 0 : a >= 10 ? 1 : 2 });
}

/** The step a blank-answers issue belongs to, from its first path. */
function tabOf(issue: StepIssue): string {
  return issue.blankPaths?.[0]?.split(".")[0] ?? "";
}

function units(rec: HouseholdRecord, lang: Lang) {
  const area = rec.meta.areaUnit === "hectare" ? "ha" : optLabel("area_units", rec.meta.areaUnit, lang);
  const vol = (rec.meta.volumeUnit || "kg").toLowerCase() === "kg" ? "kg" : rec.meta.volumeUnit;
  const cur = currencyCode(rec.meta.currencyUnit) || rec.meta.currencyUnit || "";
  return { area, vol, cur };
}

export function checkMessage(issue: StepIssue, rec: HouseholdRecord, lang: Lang): CheckMessage {
  const { area, vol, cur } = units(rec, lang);
  const s = issue.summary;
  const tx = (key: string, v: Record<string, string | number> = {}) => fill(t(key, lang), { area, vol, cur, ...v });
  const month = (m: string) => optLabel("months", m, lang);
  const msg = (what: string, todo: string, lines: string[] = []): CheckMessage => ({ what, lines, todo });

  switch (issue.reason) {
    case "no_area":
      return msg(tx("msg_no_area"), tx("msg_no_area_todo"));
    case "area_ims": {
      // Only the area that differs, as one line (JB 09.12.26: fewer rows to
      // read). When the cocoa area matches, the advice points to the other
      // crops and the fallow land.
      const comps = imsComparisons(rec);
      const lines = comps
        .filter((c) => c.over)
        .map((c) =>
          tx(`msg_area_ims_${c.which}`, {
            farmer: num(c.farmer),
            ims: num(c.ims),
            diff: fill(t(c.share > 0 ? "msg_area_ims_more" : "msg_area_ims_less", lang), { pct: Math.abs(Math.round(c.share * 100)) }),
            // No limit shown (JB 09.12.26): it would invite adjusting the value to fit.
          })
        );
      const farmOnly = comps.some((c) => c.which === "cocoa" && !c.over);
      const todo = tx(farmOnly ? "msg_area_ims_farm_todo" : "msg_area_ims_todo");
      return lines.length === 1 ? msg(lines[0], todo) : msg(tx("msg_area_ims"), todo, lines);
    }
    case "no_sales":
      return msg(tx("msg_no_sales"), tx("msg_no_sales_todo"));
    case "below_official":
      return msg(
        tx("msg_below_official"),
        tx("msg_below_official_todo"),
        belowOfficialRows(rec).map((b) => tx("msg_below_official_line", { month: month(b.month), price: num(b.price), official: num(b.official) }))
      );
    case "yield":
    case "price":
    case "cost": {
      const p = peerMedian(issue.reason, issue.summaries, s);
      const v = { value: num(p?.value ?? NaN), median: num(p?.median ?? NaN), n: p?.n ?? 0 };
      return msg(tx(`msg_${issue.reason}`, v), tx(`msg_${issue.reason}_todo`));
    }
    case "loss":
      return msg(tx("msg_loss", { cost: num(s.cocoaCost), revenue: num(s.cocoaRevenue), net: num(Math.abs(s.netCocoa)) }), tx("msg_loss_todo"));
    case "farm_loss":
      return msg(tx("msg_farm_loss", { net: num(Math.abs(s.netFarm)) }), tx("msg_farm_loss_todo"));
    case "labour":
      return msg(
        tx("msg_labour"),
        tx("msg_labour_todo"),
        labourProblems(rec).map((p) => {
          switch (p.kind) {
            case "family_cocoa":
            case "hired_cocoa":
              return tx(`msg_labour_${p.kind}`, { month: month(p.month), cocoa: num(p.cocoa), all: num(p.all) });
            case "family_cap":
              return tx("msg_labour_family_cap", { month: month(p.month), days: num(p.days), cap: num(p.cap) });
            case "no_workers":
              return tx("msg_labour_no_workers", { days: num(p.days) });
            case "no_family_days":
              return tx("msg_labour_no_family_days", { workers: p.workers });
          }
        })
      );
    case "blanks":
      return msg(
        tx("msg_blanks"),
        tx("msg_blanks_todo"),
        blankFields(rec, tabOf(issue)).map((b) =>
          b.row ? tx("msg_blanks_row", { heading: t(b.heading, lang), row: b.row, cols: b.cols.map((c) => t(c, lang)).join(", ") }) : t(b.heading, lang)
        )
      );
    case "cocoa_costs":
      return msg(tx("msg_cocoa_costs"), tx("msg_cocoa_costs_todo"), missingCostParts(rec).map((k) => t(k, lang)));
    case "no_members":
    case "no_food":
      return msg(tx(`msg_${issue.reason}`), tx(`msg_${issue.reason}_todo`));
    case "ims_sum": {
      const o = imsCocoaOverFarm(rec);
      return msg(tx("msg_ims_sum", { cocoa: num(o?.cocoa ?? NaN), farm: num(o?.farm ?? NaN) }), tx("msg_ims_sum_todo"));
    }
    case "sharecrop":
      return msg(
        tx("msg_sharecrop"),
        tx("msg_sharecrop_todo"),
        sharecropProblems(rec).map((p) =>
          p.kind === "area_no_payment" ? tx("msg_sharecrop_area_no_payment", { size: num(p.area) }) : tx("msg_sharecrop_payment_no_area", { paid: num(p.paid) })
        )
      );
    case "sales_volume":
      return msg(
        tx("msg_sales_volume"),
        tx("msg_sales_volume_todo"),
        salesVolumeProblems(rec).map((p) =>
          p.kind === "coop_over_sold"
            ? tx("msg_sales_volume_coop_over_sold", { coop: num(p.coop), sold: num(p.sold) })
            : tx("msg_sales_volume_sold_over_produced", { sold: num(p.sold), produced: num(p.produced) })
        )
      );
    case "unknowns":
      return msg(tx("msg_unknowns", { n: issue.unknownPaths?.length ?? 0 }), tx("msg_unknowns_todo"));
    default:
      return msg(t(`chk_${issue.reason}`, lang), "");
  }
}
