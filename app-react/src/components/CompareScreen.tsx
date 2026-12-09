/* CompareScreen.tsx
   Ported from renderCompareScreen()/wireCompareFilters() in docs/js/app.js. */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAppStore } from "../store/appStore";
import { t, type Lang } from "../lib/i18n";
import { compareSummary, type CompareSummary } from "../lib/compare";
import { fmt, fmtDec, columnDecimals } from "../lib/format";
import { CompareDistribution, MONEY, MONEY_TOTAL } from "./CompareDistribution";
import { checkReasons, usePendingUploads, PROCESS_REASONS, type CheckReason } from "../lib/checks";
import { checkEvidence, COMPLIANCE_CHECKS, validConfirmations } from "../lib/checkConfirm";
import type { ConfirmedCheck, HouseholdRecord } from "../lib/dataModel";
import { useMediaQuery } from "../lib/useMediaQuery";
import { PHONE_QUERY, SIDE_PANEL_QUERY } from "../lib/layout";

interface Filters {
  coop: string;
  programme: string;
  areaUnit: string;
  currency: string;
  season: string;
}
const EMPTY_FILTERS: Filters = { coop: "", programme: "", areaUnit: "", currency: "", season: "" };

/* Table columns: header label and the value each column sorts on. Numbers
   sort highest first on the first click, text A to Z; a second click on the
   same column reverses it. Blanks always go last. */
type SortValue = string | number | null | undefined;
/* core: shown by default (coach's data-quality view, 07.12.26); the rest
   appear with "More columns". group: heading in the value-filter list.
   pct: shown with "%". plainAvg: averaged even across mixed units. */
interface Column {
  key: string;
  text?: boolean;
  core?: boolean;
  group?: "vf_group_cocoa" | "vf_group_farm" | "vf_group_labour";
  pct?: boolean;
  neg?: boolean;
  plainAvg?: boolean;
  value: (s: CompareSummary) => SortValue;
}
const COLUMNS: Column[] = [
  { key: "cmp_producer", text: true, core: true, value: (s) => s.producer },
  { key: "cmp_coop", text: true, value: (s) => s.coop },
  { key: "col_season", text: true, core: true, value: (s) => s.season },
  { key: "cmp_units", text: true, value: (s) => (s.currency || s.areaUnit ? `${s.currency} / ${s.areaUnit}` : "") },
  { key: "cmp_cocoa_area", core: true, group: "vf_group_cocoa", value: (s) => s.cocoaArea },
  { key: "cmp_yield", core: true, group: "vf_group_cocoa", value: (s) => s.yieldPerArea },
  { key: "cmp_cocoa_volume", core: true, group: "vf_group_cocoa", plainAvg: true, value: (s) => s.cocoaVolume },
  { key: "cmp_cost_per_kg", core: true, group: "vf_group_cocoa", value: (s) => s.costPerKg },
  { key: "cmp_cocoa_cost", group: "vf_group_cocoa", value: (s) => s.cocoaCost },
  { key: "cmp_price_per_kg", core: true, group: "vf_group_cocoa", value: (s) => s.pricePerKg },
  { key: "cmp_margin_per_kg", group: "vf_group_cocoa", neg: true, value: (s) => s.marginPerKg },
  { key: "cmp_cocoa_other_income", core: true, group: "vf_group_cocoa", value: (s) => s.cocoaOtherIncome },
  { key: "cmp_net_cocoa", core: true, group: "vf_group_cocoa", neg: true, value: (s) => s.netCocoa },
  { key: "cmp_net_farm", core: true, group: "vf_group_farm", neg: true, value: (s) => s.netFarm },
  { key: "cmp_cocoa_income_share", group: "vf_group_farm", pct: true, value: (s) => s.cocoaIncomeShare },
  { key: "cmp_expenditure", group: "vf_group_farm", value: (s) => s.expenditure },
  { key: "cmp_gap", group: "vf_group_farm", neg: true, value: (s) => s.gap },
  { key: "cmp_per_person", group: "vf_group_farm", neg: true, value: (s) => s.perPerson },
  { key: "cmp_labour_days", group: "vf_group_labour", plainAvg: true, value: (s) => s.labourDays },
  { key: "cmp_labour_share", group: "vf_group_labour", pct: true, value: (s) => s.labourShare },
];
const CHECK_KEY = "cmp_check_col";
/** Rows of the "What the checks mean" box: chips and their explanation. */
const CHECK_INFO: [CheckReason[], string][] = [
  [["loss", "farm_loss"], "chk_help_loss"],
  [["no_area", "no_sales"], "chk_help_missing"],
  [["below_official"], "chk_help_official"],
  [["yield", "price", "cost"], "chk_help_unusual"],
  [["labour"], "chk_help_labour"],
  [["unknowns"], "chk_help_unknowns"],
  [["incomplete", "not_uploaded"], "chk_help_process"],
];
const VF_GROUPS = ["vf_group_cocoa", "vf_group_farm", "vf_group_labour"] as const;

/* Value filter: one number column against a condition, e.g. net cocoa income
   below 0 (a loss) or below the LIRP income share. Households with no value
   in that column drop out while it is on. A new filter starts on "is below"
   with an empty amount, which keeps every household until a number is typed.
   ("is negative / positive" were dropped: they were "below / above 0".) */
type ValueOp = "below" | "above" | "between" | "equal";
interface ValueFilter {
  key: string;
  op: ValueOp;
  amount: string;
  /** Upper end, for "between" only. */
  amount2?: string;
  /** Set by tapping a band of the distribution chart: the upper end is the
   *  next band's lower edge, so it is excluded and the counts match. */
  excludeUpper?: boolean;
}
const VALUE_OPS: { op: ValueOp; labelKey: string }[] = [
  { op: "below", labelKey: "vf_below" },
  { op: "above", labelKey: "vf_above" },
  { op: "between", labelKey: "vf_between" },
  { op: "equal", labelKey: "vf_equal" },
];

function passesValueFilter(s: CompareSummary, vf: ValueFilter | null): boolean {
  const col = vf && COLUMNS.find((c) => c.key === vf.key);
  if (!vf || !col) return true;
  const v = col.value(s);
  if (typeof v !== "number" || !isFinite(v)) return false;
  const amount = parseAmount(vf.amount);
  switch (vf.op) {
    case "above": return isFinite(amount) ? v > amount : true;
    case "below": return isFinite(amount) ? v < amount : true;
    case "equal": {
      // At the precision typed: "45" matches 45.3 (shown as 45 %), "126.67" only 126.67
      if (!isFinite(amount)) return true;
      const decimals = (vf.amount.split(/[.,]/)[1] ?? "").replace(/\D/g, "").length;
      const f = 10 ** Math.min(decimals, 6);
      return Math.round(v * f) === Math.round(amount * f);
    }
    case "between": {
      // Both ends included; an empty end is open, ends typed the wrong way round still work
      const to = parseAmount(vf.amount2 ?? "");
      const lo = isFinite(amount) && isFinite(to) ? Math.min(amount, to) : amount;
      const hi = isFinite(amount) && isFinite(to) ? Math.max(amount, to) : to;
      return (!isFinite(lo) || v >= lo) && (!isFinite(hi) || (vf.excludeUpper ? v < hi : v <= hi));
    }
  }
}

/** Typed amount -> number. Spaces are ignored; a comma is a thousands
 *  separator when it groups digits by three ("2,203,567"), otherwise a
 *  decimal mark ("0,45"). */
function parseAmount(raw: string): number {
  let s = raw.replace(/[\s\u00a0\u202f]/g, "");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else s = s.replace(",", ".");
  return s === "" ? NaN : Number(s);
}

function ColumnOptions({ lang }: { lang: Lang }) {
  return (
    <>
      {VF_GROUPS.map((g) => (
        <optgroup key={g} label={t(g, lang)}>
          {COLUMNS.filter((c) => c.group === g).map((c) => (
            <option key={c.key} value={c.key}>
              {t(c.key, lang)}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

function ValueFilterControl({ lang, value, onChange, currency }: { lang: Lang; value: ValueFilter | null; onChange: (v: ValueFilter | null) => void; currency?: string }) {
  // The amount's currency, when every household in view uses the same one
  const unit = value && currency && MONEY.has(value.key) ? currency : "";
  if (!value) {
    return (
      <label className="filter-chip">
        <span className="filter-chip-label">{t("filter_value", lang)}</span>
        <span className="filter-chip-caret" aria-hidden="true">
          &#9662;
        </span>
        <select aria-label={t("filter_value", lang)} value="" onChange={(e) => e.target.value && onChange({ key: e.target.value, op: "below", amount: "" })}>
          <option value="">{t("filter_value", lang)}</option>
          <ColumnOptions lang={lang} />
        </select>
      </label>
    );
  }
  const isRange = value.op === "between";
  return (
    <span className="value-filter" role="group" aria-label={t("filter_value", lang)}>
      <select className="vf-col" aria-label={t("filter_value", lang)} value={value.key} onChange={(e) => onChange({ ...value, key: e.target.value })}>
        <ColumnOptions lang={lang} />
      </select>
      <select className="vf-op" aria-label={t("vf_condition", lang)} value={value.op} onChange={(e) => onChange({ ...value, op: e.target.value as ValueOp })}>
        {VALUE_OPS.map((o) => (
          <option key={o.op} value={o.op}>
            {t(o.labelKey, lang)}
          </option>
        ))}
      </select>
      <input
        className="vf-amount"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={t(isRange ? "vf_from" : "vf_amount", lang)}
        placeholder={isRange ? t("vf_from", lang) : "0"}
        value={value.amount}
        onChange={(e) => onChange({ ...value, amount: e.target.value })}
      />
      {isRange && (
        <>
          <span className="vf-and" aria-hidden="true">–</span>
          <input
            className="vf-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-label={t("vf_to", lang)}
            placeholder={t("vf_to", lang)}
            value={value.amount2 ?? ""}
            onChange={(e) => onChange({ ...value, amount2: e.target.value, excludeUpper: false })}
          />
        </>
      )}
      {unit && <span className="vf-unit">{unit}</span>}
      <button type="button" className="vf-clear" aria-label={t("vf_clear", lang)} onClick={() => onChange(null)}>
        &times;
      </button>
    </span>
  );
}

interface SortState {
  key: string;
  desc: boolean;
}

function isBlank(v: SortValue): boolean {
  return v == null || v === "" || (typeof v === "number" && !isFinite(v));
}

function sortList(list: CompareSummary[], sort: SortState | null, reasons: Map<string, CheckReason[]>): CompareSummary[] {
  const col: Pick<Column, "text" | "value"> | null | undefined =
    sort && (sort.key === CHECK_KEY ? { value: (s) => reasons.get(s.id)?.length || null } : COLUMNS.find((c) => c.key === sort.key));
  if (!sort || !col) return list;
  return [...list].sort((a, b) => {
    const va = col.value(a), vb = col.value(b);
    if (isBlank(va) || isBlank(vb)) return isBlank(va) === isBlank(vb) ? 0 : isBlank(va) ? 1 : -1;
    const order = col.text
      ? String(va).localeCompare(String(vb), undefined, { sensitivity: "base", numeric: true })
      : (va as number) - (vb as number);
    return sort.desc ? -order : order;
  });
}

// Filter options come from the records actually on the device, so a dropdown
// never offers a cooperative or currency nobody captured.
function uniqSorted(summaries: CompareSummary[], key: keyof CompareSummary): string[] {
  const vals = new Set(summaries.map((s) => String(s[key] ?? "").trim()));
  vals.delete("");
  return [...vals].sort();
}

function cell(v: number | null | undefined, decimals: number): string {
  return v == null || !isFinite(v) ? "—" : fmtDec(v, decimals);
}
function pctCell(v: number | null | undefined): string {
  return v == null || !isFinite(v) ? "—" : `${fmt(Math.round(v))} %`;
}
function negClass(v: number | null | undefined): string {
  return v != null && isFinite(v) && v < 0 ? " negative" : "";
}

// Chips rather than four stacked full-width selects, which used most of a
// phone screen before any data appeared. An active filter shows its value
// and clears on tap; an inactive one stays a compact dropdown.
function FilterChip({
  labelKey,
  lang,
  options,
  value,
  onSelect,
  onClear,
}: {
  labelKey: string;
  lang: Lang;
  options: string[];
  value: string;
  onSelect: (v: string) => void;
  onClear: () => void;
}) {
  if (value) {
    return (
      <button type="button" className="filter-chip is-on" onClick={onClear}>
        {value}
        <span className="chip-x" aria-hidden="true">
          &times;
        </span>
      </button>
    );
  }
  return (
    <label className="filter-chip">
      <span className="filter-chip-label">{t(labelKey, lang)}</span>
      <span className="filter-chip-caret" aria-hidden="true">
        &#9662;
      </span>
      <select aria-label={t(labelKey, lang)} defaultValue="" onChange={(e) => onSelect(e.target.value)}>
        <option value="">{t("filter_all", lang)}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

/* Filters and sorting survive opening a household from the table and
   coming back (the screen unmounts in between); kept for this session only. */
const kept: { filters: Filters; sort: SortState | null; valueFilters: ValueFilter[]; distKey: string; distOpen: boolean; view: "check" | "all"; moreCols: boolean; moreFilters: boolean } = {
  view: "check", // coach's data-quality view first (JB 07.12.26)
  moreCols: false,
  moreFilters: false,
  filters: EMPTY_FILTERS,
  sort: null,
  valueFilters: [],
  distKey: "cmp_net_cocoa", // distribution chart starts on net cocoa income (JB)
  distOpen: false, // iPad: distribution panel closed until opened (kept for the session)
};

export function CompareScreen() {
  const records = useAppStore((s) => s.records);
  const lang = useAppStore((s) => s.currentLang);
  const openRecord = useAppStore((s) => s.openRecord);
  const [filters, setFilters] = useState<Filters>(kept.filters);
  const [sort, setSort] = useState<SortState | null>(kept.sort);
  // Value filters: any number of conditions, all must hold (e.g. net cocoa
  // income below the LIRP income share AND cocoa volume below its threshold).
  const [valueFilters, setValueFilters] = useState<ValueFilter[]>(kept.valueFilters);
  const [distKey, setDistKey] = useState<string>(kept.distKey);
  const [distOpen, setDistOpen] = useState<boolean>(kept.distOpen);
  const [view, setView] = useState<"check" | "all">(kept.view);
  const [moreCols, setMoreCols] = useState<boolean>(kept.moreCols);
  const [moreFilters, setMoreFilters] = useState<boolean>(kept.moreFilters);
  /** Household whose check chips are all shown (one row at a time). */
  const [checksOpen, setChecksOpen] = useState<string | null>(null);
  const [checkInfo, setCheckInfo] = useState(false);
  /** The check chip whose confirm dialog is open. */
  const [confirming, setConfirming] = useState<{ id: string; check: CheckReason } | null>(null);
  const pending = usePendingUploads(records);
  const isPhone = useMediaQuery(PHONE_QUERY);
  // Landscape iPad and laptop: chart in a side panel beside the table (JB);
  // upright iPad: collapsible strip above it (too narrow for both side by side).
  const hasSide = useMediaQuery(SIDE_PANEL_QUERY);
  useEffect(() => {
    Object.assign(kept, { filters, sort, valueFilters, distKey, distOpen, view, moreCols, moreFilters });
  }, [filters, sort, valueFilters, distKey, distOpen, view, moreCols, moreFilters]);
  // A tapped band replaces an earlier band (or range) on the same value,
  // so tapping another band moves the selection instead of narrowing to none.
  const pickBand = (key: string, lo: number | null, hi: number | null) =>
    setValueFilters([
      ...valueFilters.filter((f) => !(f.key === key && f.op === "between")),
      { key, op: "between", amount: lo === null ? "" : String(lo), amount2: hi === null ? "" : String(hi), excludeUpper: true },
    ]);
  const changeValueFilter = (i: number, next: ValueFilter | null) =>
    setValueFilters(next ? valueFilters.map((f, j) => (j === i ? next : f)) : valueFilters.filter((_, j) => j !== i));

  // The table scrolls inside its own box. Its height is fitted to the space
  // left below its top edge, so the box's sideways scrollbar is on screen
  // without scrolling the page (and above the floating menu bar of the
  // grouped look). Re-measured after every render; one resize listener.
  // With the distribution side panel (landscape iPad, laptop), table box and
  // panel get the same fixed height, so they start and end on one line (JB);
  // a short filtered table keeps the height, a long chart scrolls inside.
  const wrapRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const fit = () => {
    const el = wrapRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const reserve = document.body.classList.contains("theme-grouped") ? 112 : 32;
    const h = `${Math.max(280, window.innerHeight - top - reserve)}px`;
    el.style.maxHeight = h;
    const side = sideRef.current;
    el.style.height = side ? h : "";
    if (side) side.style.height = h;
  };
  const fitRef = useRef(fit);
  useLayoutEffect(() => {
    fitRef.current = fit;
    fit();
  });
  useEffect(() => {
    const onResize = () => fitRef.current();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const all = Object.values(records);
  if (all.length < 2) {
    return (
      <div className="panel">
        <h2 className="panel-heading">{t("compare_heading", lang)}</h2>
        <p className="section-help">{t("compare_help", lang)}</p>
        <div className="empty-state">{t("compare_need_more", lang)}</div>
      </div>
    );
  }

  const summaries = all.map(compareSummary);
  const reasons = checkReasons(summaries, records, pending);
  const opts = {
    coop: uniqSorted(summaries, "coop"),
    programme: uniqSorted(summaries, "programme"),
    areaUnit: uniqSorted(summaries, "areaUnit"),
    currency: uniqSorted(summaries, "currency"),
    season: uniqSorted(summaries, "season"),
  };

  // Drop any filter whose value no longer exists, e.g. after deleting a record.
  const effective: Filters = { ...filters };
  (Object.keys(effective) as (keyof Filters)[]).forEach((k) => {
    if (effective[k] && !opts[k].includes(effective[k])) effective[k] = "";
  });

  const filtered = summaries.filter(
    (s) =>
      (!effective.coop || s.coop.trim() === effective.coop) &&
      (!effective.programme || s.programme.trim() === effective.programme) &&
      (!effective.areaUnit || s.areaUnit === effective.areaUnit) &&
      (!effective.currency || s.currency === effective.currency) &&
      (!effective.season || s.season === effective.season) &&
      valueFilters.every((vf) => passesValueFilter(s, vf))
  );
  // Checks confirmed with the farmer (values unchanged since) leave the list.
  const confirmed = new Map(summaries.map((s) => [s.id, records[s.id] ? validConfirmations(records[s.id], s) : new Map<string, ConfirmedCheck>()]));
  const isOpenCheck = (id: string, r: CheckReason) => !PROCESS_REASONS.has(r) && !confirmed.get(id)?.has(r);
  const toCheck = filtered.filter((s) => (reasons.get(s.id) ?? []).some((r) => isOpenCheck(s.id, r)));
  const list = view === "check" ? toCheck : filtered;

  const setFilter = (key: keyof Filters, value: string) => setFilters((f) => ({ ...f, [key]: value }));
  const clearFilter = (key: keyof Filters) => setFilters((f) => ({ ...f, [key]: "" }));
  const anyFilter = Object.values(effective).some(Boolean) || valueFilters.length > 0;
  const clearAll = () => {
    setFilters(EMPTY_FILTERS);
    setValueFilters([]);
  };
  // Coop, area unit and programme sit behind "More filters"; one that is on
  // stays visible so nothing filters the table out of sight.
  const extraOn = !!(effective.coop || effective.areaUnit || effective.programme);
  const showExtra = moreFilters || extraOn;
  const currencies = new Set(list.map((s) => s.currency).filter(Boolean));
  const oneCurrency = currencies.size === 1 ? [...currencies][0] : "";

  const viewSwitch = (
    <div className="cmp-view" role="group" aria-label={t("compare_heading", lang)}>
      <button type="button" className={`cmp-view-btn${view === "check" ? " is-on" : ""}`} aria-pressed={view === "check"} onClick={() => setView("check")}>
        {t("cmp_view_check", lang)} <span className="cmp-view-n">{toCheck.length}</span>
      </button>
      <button type="button" className={`cmp-view-btn${view === "all" ? " is-on" : ""}`} aria-pressed={view === "all"} onClick={() => setView("all")}>
        {t("cmp_view_all", lang)} <span className="cmp-view-n">{filtered.length}</span>
      </button>
    </div>
  );
  // What each check means: behind a button, one line per chip (JB 07.12.26:
  // the paragraph on top was too much and hard to read).
  const checkInfoButton = (
    <button type="button" className="filter-chip cmp-info-btn" aria-expanded={checkInfo} onClick={() => setCheckInfo(!checkInfo)}>
      <span className="cmp-info-i" aria-hidden="true">i</span>
      {t("cmp_check_info", lang)}
    </button>
  );
  const checkInfoBox = checkInfo && (
    <div className="cmp-check-info" role="region" aria-label={t("cmp_check_info", lang)}>
      <dl>
        {CHECK_INFO.map(([chips, help]) => (
          <div key={help} className="cmp-check-info-row">
            <dt>
              {chips.map((r) => (
                <span key={r} className={`chk-chip chk-${r}`}>{t(`chk_${r}`, lang)}</span>
              ))}
            </dt>
            <dd>{t(help, lang)}</dd>
          </div>
        ))}
      </dl>
      <p className="field-hint">{t("chk_help_footer", lang)}</p>
    </div>
  );

  const filterBar = (
    <div className="filter-bar">
      <FilterChip labelKey="filter_season" lang={lang} options={opts.season} value={effective.season} onSelect={(v) => setFilter("season", v)} onClear={() => clearFilter("season")} />
      <FilterChip labelKey="filter_currency" lang={lang} options={opts.currency} value={effective.currency} onSelect={(v) => setFilter("currency", v)} onClear={() => clearFilter("currency")} />
      {showExtra && (
        <>
          <FilterChip labelKey="filter_area_unit" lang={lang} options={opts.areaUnit} value={effective.areaUnit} onSelect={(v) => setFilter("areaUnit", v)} onClear={() => clearFilter("areaUnit")} />
          <FilterChip labelKey="filter_coop" lang={lang} options={opts.coop} value={effective.coop} onSelect={(v) => setFilter("coop", v)} onClear={() => clearFilter("coop")} />
          <FilterChip labelKey="filter_programme" lang={lang} options={opts.programme} value={effective.programme} onSelect={(v) => setFilter("programme", v)} onClear={() => clearFilter("programme")} />
        </>
      )}
      {!extraOn && (
        <button type="button" className="filter-chip filter-more" aria-expanded={showExtra} onClick={() => setMoreFilters(!moreFilters)}>
          {t(showExtra ? "filter_fewer" : "filter_more", lang)}
          <span className="filter-chip-caret" aria-hidden="true">
            {showExtra ? "▴" : "▾"}
          </span>
        </button>
      )}
      {valueFilters.map((vf, i) => (
        <ValueFilterControl key={i} lang={lang} value={vf} currency={oneCurrency} onChange={(next) => changeValueFilter(i, next)} />
      ))}
      <ValueFilterControl lang={lang} value={null} onChange={(next) => next && setValueFilters([...valueFilters, next])} />
      {anyFilter && (
        <button type="button" className="filter-clear-all" onClick={clearAll}>
          {t("filter_clear_all", lang)}
        </button>
      )}
      <span className="filter-count">
        {list.length} {t("search_showing", lang)} {summaries.length}
      </span>
    </div>
  );

  const head = (
    <>
      <div className="wide-only">
        <h2 className="panel-heading">{t("compare_heading", lang)}</h2>
        <p className="section-help">{t("compare_help", lang)}</p>
      </div>
      <div className="cmp-view-row">
        {viewSwitch}
        {checkInfoButton}
      </div>
      {checkInfoBox}
      {filterBar}
    </>
  );

  if (!list.length) {
    return (
      <div className="panel">
        {head}
        <div className="empty-state">
          {view === "check" && filtered.length ? t("cmp_all_ok", lang) : t("compare_no_match", lang)}
          {anyFilter && (
            <div className="empty-actions">
              <button type="button" className="btn btn-secondary" onClick={clearAll}>
                {t("filter_clear_all", lang)}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Money and per-area figures across different currencies or area units are
  // not the same quantity, so averaging them produces a number that means
  // nothing. Blank those averages rather than hand an enumerator a wrong figure.
  const mixedUnits = new Set(list.map((s) => s.currency + "|" + s.areaUnit)).size > 1;

  const avg = (pick: (s: CompareSummary) => SortValue): number | null => {
    const vals = list.map(pick).filter((v): v is number => typeof v === "number" && isFinite(v));
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };

  const sorted = sortList(list, sort, reasons);
  const toggleSort = (key: string, text?: boolean) => {
    setSort((cur) => (cur && cur.key === key ? { key, desc: !cur.desc } : { key, desc: !text }));
    // Sort-follow (JB): the distribution chart shows the number column just sorted
    if (!text && key !== CHECK_KEY) setDistKey(key);
  };
  const cols = COLUMNS.filter((c) => moreCols || c.core);
  // One number of decimals per column, from the households on screen
  const decimals = new Map(
    cols.map((c) => [c.key, columnDecimals(sorted.map((s) => c.value(s)).filter((v): v is number => typeof v === "number"), MONEY_TOTAL.has(c.key))])
  );
  const numCell = (c: Column, v: SortValue) => {
    const n = typeof v === "number" ? v : null;
    return c.pct ? pctCell(n) : cell(n, decimals.get(c.key) ?? 0);
  };
  const sortHeader = (key: string, label: string, text?: boolean, num?: boolean) => {
    const active = sort?.key === key;
    return (
      <th key={key} className={num ? "num" : undefined} aria-sort={active ? (sort.desc ? "descending" : "ascending") : undefined}>
        <button type="button" className={`sort-btn${active ? " is-on" : ""}`} onClick={() => toggleSort(key, text)}>
          {label}
          <span className="sort-icon" aria-hidden="true">
            {active ? (sort.desc ? "▼" : "▲") : "↕"}
          </span>
        </button>
      </th>
    );
  };
  const distribution = (variant: "phone" | "panel" | "strip") => (
    <CompareDistribution
      list={list}
      columns={COLUMNS.filter((c) => !c.text)}
      metricKey={distKey}
      onMetric={setDistKey}
      mixedUnits={mixedUnits}
      lang={lang}
      onPickBand={pickBand}
      onOpen={openRecord}
      variant={variant}
    />
  );

  return (
    <div className="panel">
      {head}
      {mixedUnits && <p className="warn-note">{t("compare_mixed_currency", lang)}</p>}
      {/* Phone: the chart and its list are the whole view (table hidden).
          iPad: collapsible panel above the table. Desktop: side panel. */}
      {isPhone && distribution("phone")}
      {!isPhone && !hasSide && (
        <details className="cmp-dist-panel" open={distOpen} onToggle={(e) => setDistOpen(e.currentTarget.open)}>
          <summary>{t("dist_panel", lang)}</summary>
          {distribution("strip")}
        </details>
      )}
      {!isPhone && (
        <div className="cmp-table-tools">
          <button type="button" className="filter-chip" aria-pressed={moreCols} onClick={() => setMoreCols(!moreCols)}>
            {t(moreCols ? "cmp_fewer_cols" : "cmp_more_cols", lang)}
          </button>
        </div>
      )}
      <div className={hasSide && !isPhone ? "cmp-desk" : undefined}>
      {hasSide && !isPhone && <aside className="cmp-side" ref={sideRef}>{distribution("panel")}</aside>}
      <div className="table-wrap compare-table-wrap" ref={wrapRef}>
        <table className="data-table results-table compare-table">
          <thead>
            <tr>
              {sortHeader(COLUMNS[0].key, t(COLUMNS[0].key, lang), true)}
              {sortHeader(CHECK_KEY, t(CHECK_KEY, lang))}
              {cols.slice(1).map((c) => sortHeader(c.key, t(c.key, lang), c.text, !c.text))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((s) => (
              <tr key={s.id}>
                <td className="row-head">
                  <button type="button" className="cmp-open" onClick={() => openRecord(s.id)} title={t("btn_open_record", lang)}>
                    {s.producer || t("unnamed_household", lang)}
                  </button>
                </td>
                {(() => {
                  // One chip and "+n" keeps the column narrow and the row on one
                  // line; "+n" opens all of them in the row (JB 07.12.26: hover
                  // was too slow, and touch screens have none). Value checks first.
                  // Order: open value checks, confirmed ones, then process chips.
                  // Value chips open the confirm dialog (JB 09.12.26).
                  const all = reasons.get(s.id) ?? [];
                  const done = confirmed.get(s.id);
                  const ordered = [
                    ...all.filter((r) => isOpenCheck(s.id, r)),
                    ...all.filter((r) => done?.has(r)),
                    ...all.filter((r) => PROCESS_REASONS.has(r)),
                  ];
                  const open = checksOpen === s.id;
                  const shown = open ? ordered : ordered.slice(0, 1);
                  return (
                    <td className={`cmp-check${open ? " is-open" : ""}`}>
                      {shown.map((r) =>
                        PROCESS_REASONS.has(r) ? (
                          <span key={r} className={`chk-chip chk-${r}`}>{t(`chk_${r}`, lang)}</span>
                        ) : (
                          <button
                            key={r}
                            type="button"
                            className={`chk-chip chk-${r}${done?.has(r) ? " is-confirmed" : ""}`}
                            onClick={() => setConfirming({ id: s.id, check: r })}
                          >
                            {done?.has(r) && <span aria-hidden="true">✓ </span>}
                            {t(`chk_${r}`, lang)}
                            {done?.has(r) && <span className="visually-hidden"> ({t("chk_confirmed", lang)})</span>}
                          </button>
                        )
                      )}
                      {ordered.length > 1 && (
                        <button
                          type="button"
                          className="chk-more"
                          aria-expanded={open}
                          aria-label={open ? t("cmp_checks_less", lang) : `${t("cmp_checks_all", lang)} (${ordered.length})`}
                          onClick={() => setChecksOpen(open ? null : s.id)}
                        >
                          {open ? "−" : `+${ordered.length - 1}`}
                        </button>
                      )}
                    </td>
                  );
                })()}
                {cols.slice(1).map((c) => {
                  if (c.key === "cmp_units") return <td key={c.key}>{(s.currency || "—") + " / " + (s.areaUnit || "—")}</td>;
                  const v = c.value(s);
                  if (c.text) return <td key={c.key}>{(v as string) || "—"}</td>;
                  return (
                    <td key={c.key} className={`num${c.neg ? negClass(typeof v === "number" ? v : null) : ""}`}>
                      {numCell(c, v)}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="total-row">
              <td className="row-head">
                {t("compare_avg", lang)} ({list.length})
              </td>
              <td></td>
              {cols.slice(1).map((c) =>
                c.text ? (
                  <td key={c.key}></td>
                ) : (
                  <td key={c.key} className="num">
                    {!c.pct && !c.plainAvg && mixedUnits ? "—" : numCell(c, avg(c.value))}
                  </td>
                )
              )}
            </tr>
          </tbody>
        </table>
      </div>
      </div>
      <p className="section-help wide-only">{t("cmp_gap_help", lang)}</p>
      {confirming && records[confirming.id] && (
        <CheckConfirmDialog
          record={records[confirming.id]}
          summary={compareSummary(records[confirming.id])}
          check={confirming.check}
          lang={lang}
          onClose={() => setConfirming(null)}
        />
      )}
    </div>
  );
}

/* Confirm a check with the farmer (JB 09.12.26): a required note, saved in
   the record. A confirmation whose values have changed since is shown as
   such, with its note ready to reuse. */
function CheckConfirmDialog({
  record,
  summary,
  check,
  lang,
  onClose,
}: {
  record: HouseholdRecord;
  summary: CompareSummary;
  check: CheckReason;
  lang: Lang;
  onClose: () => void;
}) {
  const setConfirmedChecks = useAppStore((s) => s.setConfirmedChecks);
  const list = record.meta.confirmedChecks ?? [];
  const stored = list.find((c) => c.check === check);
  const evidence = checkEvidence(check, record, summary);
  const valid = stored && stored.evidence === evidence ? stored : null;
  const [note, setNote] = useState(stored?.note ?? "");
  const help = CHECK_INFO.find(([chips]) => chips.includes(check))?.[1];
  const compliance = COMPLIANCE_CHECKS.has(check);
  const others = list.filter((c) => c.check !== check);
  const save = () => {
    setConfirmedChecks(record.meta.id, [...others, { check, note: note.trim(), at: new Date().toISOString(), evidence }]);
    onClose();
  };
  const remove = () => {
    setConfirmedChecks(record.meta.id, others);
    onClose();
  };
  const date = (iso: string) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "" : d.toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "2-digit" });
  };
  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-box chk-confirm" role="dialog" aria-modal="true" aria-labelledby="chk-confirm-title">
        <h3 id="chk-confirm-title">{t(`chk_${check}`, lang)}</h3>
        <p className="field-hint">{record.profile.producerName || t("unnamed_household", lang)}</p>
        {help && <p>{t(help, lang)}</p>}
        {valid ? (
          <>
            <p>
              <strong>
                {t("chk_confirmed_on", lang)} {date(valid.at)}:
              </strong>{" "}
              {valid.note}
            </p>
            {compliance && <p className="chk-compliance">{t("chk_compliance_flag", lang)}</p>}
            <div className="modal-actions">
              <button type="button" className="btn" onClick={remove}>
                {t("chk_unconfirm", lang)}
              </button>
              <button type="button" className="btn" onClick={onClose}>
                {t("chk_close", lang)}
              </button>
            </div>
          </>
        ) : (
          <>
            {stored && <p className="chk-compliance">{t("chk_changed_since", lang)}</p>}
            <label className="chk-note">
              <span>{t("chk_note_label", lang)}</span>
              <textarea className="field" rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
            </label>
            {compliance && <p className="field-hint">{t("chk_compliance_hint", lang)}</p>}
            <div className="modal-actions">
              <button type="button" className="btn" onClick={onClose}>
                {t("btn_cancel", lang)}
              </button>
              <button type="button" className="btn btn-secondary" disabled={!note.trim()} onClick={save}>
                {t("chk_confirm_btn", lang)}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
