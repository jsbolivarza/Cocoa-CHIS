/* CheckConfirmDialog.tsx
   Used by Compare and by a step's "Mark as complete" checks. */

import { useState } from "react";
import { useAppStore } from "../store/appStore";
import { t, type Lang } from "../lib/i18n";
import type { HouseholdRecord } from "../lib/dataModel";
import { CHECK_INFO, type CheckReason } from "../lib/checks";
import { checkEvidence } from "../lib/checkConfirm";

/* Confirm a check with the farmer (JB 09.12.26): a required note, saved in
   the record. A confirmation whose values have changed since is shown as
   such, with its note ready to reuse. */
export function CheckConfirmDialog({
  record,
  check,
  lang,
  onClose,
}: {
  record: HouseholdRecord;
  check: CheckReason;
  lang: Lang;
  onClose: () => void;
}) {
  const setConfirmedChecks = useAppStore((s) => s.setConfirmedChecks);
  const list = record.meta.confirmedChecks ?? [];
  const stored = list.find((c) => c.check === check);
  const evidence = checkEvidence(check, record);
  const valid = stored && stored.evidence === evidence ? stored : null;
  const [note, setNote] = useState(stored?.note ?? "");
  const help = CHECK_INFO.find(([chips]) => chips.includes(check))?.[1];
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
            <p className="chk-compliance">{t("chk_compliance_flag", lang)}</p>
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
            <p className="field-hint">{t("chk_compliance_hint", lang)}</p>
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
