/* StepFooter.tsx
   Ported from renderStepFooter() in docs/js/app.js. Rendered after the tab's
   own content, inside #tab-content — not a separate shell element — so it
   is the same across every tab without each one having to know it exists.

   "Mark as complete" first runs the step's checks (JB 09.12.26, lib/checks.ts
   stepIssues): with nothing found the step is marked at once; otherwise a list
   shows above the buttons, updated while the coach corrects the data. A
   warning, not a lock: "Mark complete anyway". A price below the official
   price can be confirmed with the farmer right there (goes to compliance). */

import { useState } from "react";
import { useAppStore } from "../store/appStore";
import { t, type Lang } from "../lib/i18n";
import { TABS } from "../lib/tabs";
import { stepIssues, type CheckReason, type StepIssue } from "../lib/checks";
import { belowOfficialRows } from "../lib/checkConfirm";
import { checkMessage } from "../lib/checkMessages";
import { imsComparisons } from "../lib/imsArea";
import type { HouseholdRecord } from "../lib/dataModel";
import { StepIcon } from "./StepIcon";
import { CheckConfirmDialog } from "./CheckConfirmDialog";
import { CheckChip } from "./CheckChip";

/** Scrolls to a number field by its record path and puts the cursor in it. */
function goToField(path: string) {
  const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-path="${CSS.escape(path)}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  if (!el.disabled) el.focus({ preventScroll: true });
}

/** The field a check points to, when it is one fixed field. */
const FIELD_OF: Partial<Record<CheckReason, string>> = {
  ims_sum: "profile.cocoaAreaIms",
  no_food: "expenditures.food.q1",
  sales_volume: "profile.cocoaVolumeSoldCoop",
};

/** On Profile the labour check is one line pointing to the Labour step, where
 *  the months are listed (JB 09.12.26): Profile holds only the members. */
function LabourOnProfile({ lang, onGo }: { lang: Lang; onGo: () => void }) {
  return (
    <li className="step-check">
      <h4 className="step-check-title">
        <CheckChip reason="labour" lang={lang} />
      </h4>
      <p className="step-check-help">{t("msg_labour_profile", lang)}</p>
      <div className="step-check-actions">
        <button type="button" className="btn" onClick={onGo}>
          {t("step_go_to_labour", lang)}
        </button>
      </div>
    </li>
  );
}

function IssueRow({ issue, record, lang, onConfirm }: { issue: StepIssue; record: HouseholdRecord; lang: Lang; onConfirm: (r: CheckReason) => void }) {
  const below = issue.reason === "below_official" ? belowOfficialRows(record) : [];
  const ims = issue.reason === "area_ims" ? imsComparisons(record).find((c) => c.over) : undefined;
  const firstPath = below.length
    ? `revenues.cocoaSales.${below[0].idx}.price`
    : ims
      ? ims.path
      : (issue.unknownPaths?.[0] ?? issue.blankPaths?.[0] ?? FIELD_OF[issue.reason]);
  const m = checkMessage(issue, record, lang);
  return (
    <li className="step-check">
      <h4 className="step-check-title">
        <CheckChip reason={issue.reason} lang={lang} />
      </h4>
      <p className="step-check-help">{m.what}</p>
      {m.lines.length > 0 && (
        <ul className="step-check-months">
          {m.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
      {m.todo && <p className="step-check-help step-check-todo">{m.todo}</p>}
      <div className="step-check-actions">
        {firstPath && (
          <button type="button" className="btn" onClick={() => goToField(firstPath)}>
            {t("step_go_to_field", lang)}
          </button>
        )}
        {issue.reason === "below_official" && (
          <button type="button" className="btn" onClick={() => onConfirm(issue.reason)}>
            {t("chk_confirm_btn", lang)}
          </button>
        )}
      </div>
    </li>
  );
}

export function StepFooter() {
  const record = useAppStore((s) => s.record);
  const records = useAppStore((s) => s.records);
  const currentTab = useAppStore((s) => s.currentTab);
  const currentLang = useAppStore((s) => s.currentLang);
  const switchTab = useAppStore((s) => s.switchTab);
  const toggleStepComplete = useAppStore((s) => s.toggleStepComplete);
  /** Step whose check list is open (closes when the coach changes step). */
  const [checking, setChecking] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<CheckReason | null>(null);
  if (!record) return null;

  const idx = TABS.indexOf(currentTab as (typeof TABS)[number]);
  const done = Array.isArray(record.meta.completedSteps) ? record.meta.completedSteps : [];
  const isDone = done.includes(currentTab);
  const open = checking === currentTab && !isDone;
  const issues = open ? stepIssues(currentTab, record, records) : [];

  const onComplete = () => {
    if (isDone) {
      toggleStepComplete(currentTab);
      return;
    }
    if (stepIssues(currentTab, record, records).length) setChecking(currentTab);
    else toggleStepComplete(currentTab);
  };
  const completeAnyway = () => {
    setChecking(null);
    toggleStepComplete(currentTab);
  };

  return (
    <div className="step-footer">
      {open && (
        <section className="step-checks" aria-live="polite" aria-labelledby="step-checks-title">
          <h3 id="step-checks-title">{t(issues.length ? "step_checks_title" : "step_checks_none", currentLang)}</h3>
          {issues.length > 0 && (
            <ul>
              {issues.map((i) =>
                currentTab === "profile" && i.reason === "labour" ? (
                  <LabourOnProfile key={i.reason} lang={currentLang} onGo={() => switchTab("labour")} />
                ) : (
                  <IssueRow key={i.reason} issue={i} record={record} lang={currentLang} onConfirm={setConfirming} />
                )
              )}
            </ul>
          )}
          <div className="step-check-actions">
            <button type="button" className="btn" onClick={() => setChecking(null)}>
              {t("chk_close", currentLang)}
            </button>
            <button type="button" className="btn btn-secondary" onClick={completeAnyway}>
              {t(issues.length ? "step_complete_anyway" : "step_mark_complete", currentLang)}
            </button>
          </div>
        </section>
      )}
      <div className="step-footer-actions">
        {/* Results is read-only, so there is nothing there to mark complete. */}
        {currentTab !== "results" && (
          <button
            type="button"
            className={`btn btn-complete ${isDone ? "is-done" : ""}`}
            aria-expanded={isDone ? undefined : open}
            onClick={onComplete}
          >
            <span className="step-icon" aria-hidden="true">
              <StepIcon state={isDone ? "complete" : "empty"} />
            </span>
            {t(isDone ? "step_marked_complete" : "step_mark_complete", currentLang)}
          </button>
        )}
        {idx > 0 && (
          <button type="button" className="btn" onClick={() => switchTab(TABS[idx - 1])}>
            {t("step_back", currentLang)}
          </button>
        )}
        {idx < TABS.length - 1 && (
          <button type="button" className="btn btn-secondary" onClick={() => switchTab(TABS[idx + 1])}>
            {t("step_next", currentLang)}
          </button>
        )}
      </div>
      {confirming && <CheckConfirmDialog record={record} check={confirming} lang={currentLang} onClose={() => setConfirming(null)} />}
    </div>
  );
}
