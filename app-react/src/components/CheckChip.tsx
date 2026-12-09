/* CheckChip.tsx
   One chip for a check, the same on Compare, in the Mark as complete panel
   and in "What the checks mean" (JB 09.12.26). Levels, each with its own
   leading icon so colour is never the only cue:
   - data to correct (SEVERE_CHECKS): red, alert icon;
   - check with farmer: amber, speech-bubble icon;
   - confirmed price below the official price: grey, tick; tapping it shows
     the coach's note (hover does not exist on the iPad);
   - process chips (steps not complete, not uploaded, "doesn't know"): grey.
   Labels are slightly square; only things you can tap are full pills. */

import { useState } from "react";
import { t, type Lang } from "../lib/i18n";
import { checkLevel, type CheckLevel, type CheckReason } from "../lib/checks";
import type { ConfirmedCheck } from "../lib/dataModel";

/** Leading icon of a level (none for process chips). */
export function CheckLevelIcon({ level }: { level: CheckLevel }) {
  if (level === "plain") return null;
  return (
    <svg className="chk-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {level === "fix" && (
        <>
          <circle cx="12" cy="12" r="9.5" />
          <path d="M12 7v6M12 16.5v.5" />
        </>
      )}
      {level === "farmer" && <path d="M4 5.5h16v10H10l-4.5 4v-4H4z" />}
      {level === "done" && <path d="M5 12.5l4.5 4.5L19 7.5" />}
    </svg>
  );
}

const LEVEL_TEXT: Record<CheckLevel, string> = { fix: "chk_severe", farmer: "hub_check", done: "chk_confirmed", plain: "" };

export function CheckChip({ reason, lang, confirmed }: { reason: CheckReason; lang: Lang; confirmed?: ConfirmedCheck }) {
  const [noteOpen, setNoteOpen] = useState(false);
  const level = checkLevel(reason, confirmed);
  const cls = `chk-chip chk-${reason} is-${level}`;
  const inner = (
    <>
      <CheckLevelIcon level={level} />
      {t(`chk_${reason}`, lang)}
      {LEVEL_TEXT[level] && <span className="visually-hidden"> ({t(LEVEL_TEXT[level], lang)})</span>}
    </>
  );
  if (!confirmed) return <span className={cls}>{inner}</span>;
  // A confirmed check: the chip opens its note (tap or keyboard).
  return (
    <span className="chk-confirmed-wrap">
      <button type="button" className={`${cls} is-tappable`} aria-expanded={noteOpen} onClick={() => setNoteOpen(!noteOpen)}>
        {inner}
        <span className="chk-caret" aria-hidden="true">{noteOpen ? "▴" : "▾"}</span>
      </button>
      {noteOpen && <span className="chk-note-pop">{confirmed.note}</span>}
    </span>
  );
}

/** Plain "check with farmer" chip, for cues outside the check list: Profile
 *  farm distribution (IMS area), Since last season card, Farmer history. */
export function FarmerChip({ lang }: { lang: Lang }) {
  return (
    <span className="chk-chip is-farmer">
      <CheckLevelIcon level="farmer" />
      {t("hub_check", lang)}
    </span>
  );
}

/** "2 to check" beside a step: red when one of them is data to correct. */
export function CheckCount({ n, severe, lang, compact }: { n: number; severe: boolean; lang: Lang; compact?: boolean }) {
  const label = t("chk_count", lang).replace("{n}", String(n));
  return (
    <span className={`chk-count${severe ? " chk-severe" : ""}`} title={compact ? label : undefined}>
      <CheckLevelIcon level={severe ? "fix" : "farmer"} />
      {compact ? <span aria-hidden="true">{n}</span> : label}
      {compact && <span className="visually-hidden">{label}</span>}
    </span>
  );
}
