/* CheckChip.tsx
   One chip for a check, the same on Compare, in the Mark as complete panel
   and in "What the checks mean" (JB 09.12.26). Two levels: red with "!" for
   values that cannot be right (SEVERE_CHECKS), amber "check with farmer" for
   the rest; a confirmed price below the official price is grey with a tick. */

import { t, type Lang } from "../lib/i18n";
import { SEVERE_CHECKS, type CheckReason } from "../lib/checks";
import type { ConfirmedCheck } from "../lib/dataModel";

export function CheckChip({ reason, lang, confirmed }: { reason: CheckReason; lang: Lang; confirmed?: ConfirmedCheck }) {
  const severe = !confirmed && SEVERE_CHECKS.has(reason);
  return (
    <span
      className={`chk-chip chk-${reason}${severe ? " chk-severe" : ""}${confirmed ? " is-confirmed" : ""}`}
      title={confirmed ? confirmed.note : undefined}
    >
      {confirmed && <span aria-hidden="true">✓ </span>}
      {severe && <span aria-hidden="true">! </span>}
      {t(`chk_${reason}`, lang)}
      {severe && <span className="visually-hidden"> ({t("chk_severe", lang)})</span>}
      {confirmed && <span className="visually-hidden"> ({t("chk_confirmed", lang)}: {confirmed.note})</span>}
    </span>
  );
}

/** "2 to check" beside a step: red when one of them cannot be right. */
export function CheckCount({ n, severe, lang, compact }: { n: number; severe: boolean; lang: Lang; compact?: boolean }) {
  const label = t("chk_count", lang).replace("{n}", String(n));
  return (
    <span className={`chk-count${severe ? " chk-severe" : ""}`} title={compact ? label : undefined}>
      {severe && <span aria-hidden="true">! </span>}
      {compact ? <span aria-hidden="true">{n}</span> : label}
      {compact && <span className="visually-hidden">{label}</span>}
    </span>
  );
}
