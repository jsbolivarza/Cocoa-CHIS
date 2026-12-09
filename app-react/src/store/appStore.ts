/* appStore.ts
   Global app state via Zustand — the React equivalent of the vanilla app's
   module-level `let record`, `let records`, `let screen`, etc. in app.js.
   One store instead of scattered globals, but the same shape of state. */

import { create } from "zustand";
import type { ConfirmedCheck, HouseholdRecord, TableRow } from "../lib/dataModel";
import { emptyRecord, emptyRow, TABLE_SCHEMAS, unknownFieldsAfterRowRemoval } from "../lib/dataModel";
import type { RosterEntry } from "../lib/storage";
import * as storage from "../lib/storage";
import { t, type Lang } from "../lib/i18n";
import { getPath, setPathImmutable } from "../lib/paths";
import type { ListTab } from "../lib/tabs";
import { WIDE_QUERY } from "../lib/layout";

// Tablet and laptop open a record on its hub; phones keep the step tabs
// and start on Consent, since their layout has no hub entry point.
function firstTab(): string {
  return window.matchMedia(WIDE_QUERY).matches ? "hub" : "consent";
}

export type Screen = "list" | "editor" | "history";
export type SaveStatus = "saved" | "saving";

interface ConfirmOptions {
  /** i18n key for the confirm button. Defaults to "btn_delete_record" — the
   *  vanilla app's showConfirmModal() only ever confirmed deletions, so
   *  that was a safe hardcode there; callers for anything else (e.g.
   *  "Start new season") must pass their own. */
  confirmLabel?: string;
  /** Red/destructive styling. Defaults to true, matching the delete-only
   *  assumption above. */
  danger?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
  message: string;
  onConfirm: () => void;
}

interface AppState {
  records: Record<string, HouseholdRecord>;
  currentRecordId: string | null;
  record: HouseholdRecord | null;
  screen: Screen;
  currentTab: string;
  listTab: ListTab;
  currentLang: Lang;
  saveStatus: SaveStatus;
  /** When the open record last reached IndexedDB, for "Saved hh:mm". */
  savedAt: string | null;
  loaded: boolean;
  confirmRequest: ConfirmRequest | null;
  // In memory only, like the vanilla app: a search that survived a restart
  // would hide records with no visible reason why. Lives in the store (not
  // component state) because the search box renders in the header bar while
  // the results it filters render in the records screen below it.
  recordSearch: string;
  // Which farmer's group is open on the "history" screen. Set by
  // openFarmerHistory(), cleared by goToList() same as currentRecordId.
  historyFarmerId: string | null;
  /** Producer roster imported on Settings; empty means producer code stays
   *  free text. */
  roster: RosterEntry[];

  init: () => Promise<void>;
  setLang: (lang: Lang) => void;
  createRecord: () => Promise<void>;
  startNewSeason: (sourceId: string) => Promise<void>;
  openRecord: (id: string, tab?: string) => void;
  openFarmerHistory: (farmerId: string) => void;
  goToList: () => void;
  deleteRecordById: (id: string) => Promise<void>;
  clearAll: () => Promise<void>;
  /** Imports a JSON export; ids kept, most recent version wins. */
  importRecords: (parsed: unknown) => Promise<storage.MergeResult>;
  /** Merges households downloaded from the server (most recent wins). */
  mergeDownloaded: (serverRecords: HouseholdRecord[]) => Promise<storage.MergeResult>;
  switchTab: (tab: string) => void;
  switchListTab: (tab: ListTab) => void;
  updateField: (path: string, value: unknown) => void;
  /** Several path/value pairs as one edit and one save. */
  updateFields: (changes: [string, unknown][]) => void;
  /** Marks or unmarks a number field as "Doesn't know"; marking clears it. */
  toggleUnknown: (path: string) => void;
  /** Replaces one household's confirmed checks (Compare); it need not be open. */
  setConfirmedChecks: (id: string, list: ConfirmedCheck[]) => Promise<void>;
  setRoster: (entries: RosterEntry[]) => Promise<void>;
  clearRoster: () => Promise<void>;
  addRow: (schemaKey: string, arrPath: string) => void;
  removeRow: (arrPath: string, idx: number) => void;
  toggleStepComplete: (tab: string) => void;
  linkToExistingFarmer: (farmerId: string) => void;
  askConfirm: (message: string, onConfirm: () => void, options?: ConfirmOptions) => void;
  closeConfirm: () => void;
  setRecordSearch: (v: string) => void;
}

// Module-level, like the vanilla app's saveTimer — one debounce in flight at
// a time is the whole point, so it does not belong inside the store's state.
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export const useAppStore = create<AppState>((set, get) => ({
  records: {},
  currentRecordId: null,
  record: null,
  screen: "list",
  currentTab: "consent",
  listTab: "records",
  currentLang: ((storage.loadLangPref() as Lang) || "en"),
  saveStatus: "saved",
  savedAt: null,
  loaded: false,
  confirmRequest: null,
  recordSearch: "",
  historyFarmerId: null,
  roster: [],

  init: async () => {
    const [records, roster] = await Promise.all([storage.loadAllRecords(), storage.loadRoster()]);
    set({ records, roster, loaded: true });
  },

  setRoster: async (entries) => {
    await storage.replaceRoster(entries);
    set({ roster: [...entries].sort((a, b) => a.producerCode.localeCompare(b.producerCode)) });
  },
  clearRoster: async () => {
    await storage.clearRoster();
    set({ roster: [] });
  },

  setLang: (lang) => {
    storage.saveLangPref(lang);
    set({ currentLang: lang });
  },

  createRecord: async () => {
    const rec = emptyRecord();
    rec.meta.language = get().currentLang;
    await storage.saveRecord(rec);
    set((s) => ({
      records: { ...s.records, [rec.meta.id]: rec },
      currentRecordId: rec.meta.id,
      record: rec,
      screen: "editor",
      currentTab: firstTab(),
      savedAt: rec.meta.updatedAt,
      historyFarmerId: null,
    }));
  },

  // "Start new season for this household" on a record card. Ported nowhere
  // from the vanilla app — new feature — but follows createRecord()'s exact
  // shape, just seeded from an existing record via emptyRecord(linkTo).
  startNewSeason: async (sourceId) => {
    const source = get().records[sourceId];
    if (!source) return;
    const rec = emptyRecord(source);
    rec.meta.language = get().currentLang;
    await storage.saveRecord(rec);
    set((s) => ({
      records: { ...s.records, [rec.meta.id]: rec },
      currentRecordId: rec.meta.id,
      record: rec,
      screen: "editor",
      currentTab: firstTab(),
      savedAt: rec.meta.updatedAt,
      historyFarmerId: null,
    }));
  },

  openRecord: (id, tab) => {
    const rec = get().records[id];
    if (!rec) return;
    set({ currentRecordId: id, record: rec, screen: "editor", currentTab: tab ?? firstTab(), savedAt: rec.meta.updatedAt, historyFarmerId: null });
  },

  openFarmerHistory: (farmerId) => set({ screen: "history", historyFarmerId: farmerId }),

  goToList: () => set({ screen: "list", currentRecordId: null, record: null, historyFarmerId: null }),

  deleteRecordById: async (id) => {
    await storage.deleteRecord(id);
    set((s) => {
      const records = { ...s.records };
      delete records[id];
      const closingCurrent = s.currentRecordId === id;
      return closingCurrent
        ? { records, screen: "list", currentRecordId: null, record: null }
        : { records };
    });
  },

  clearAll: async () => {
    await storage.clearAllRecords();
    set({
      records: {},
      currentRecordId: null,
      record: null,
      screen: "list",
      listTab: "records",
      recordSearch: "",
    });
  },

  // Ported from the import-file-input "change" handler in docs/js/app.js.
  // Returns the merge counts; the caller opens the record directly for a
  // single-record import, otherwise stays on the list.
  importRecords: async (parsed) => {
    const result = await storage.importRecords(parsed, get().records);
    if (result.stored.length) {
      set((s) => {
        const records = { ...s.records };
        result.stored.forEach((r) => {
          records[r.meta.id] = r;
        });
        // Same as mergeDownloaded: never leave an older version open.
        const open = s.currentRecordId ? records[s.currentRecordId] : null;
        return open ? { records, record: open } : { records };
      });
    }
    return result;
  },

  mergeDownloaded: async (serverRecords) => {
    const result = await storage.mergeServerRecords(serverRecords, get().records);
    if (result.stored.length) {
      set((s) => {
        const records = { ...s.records };
        result.stored.forEach((r) => {
          records[r.meta.id] = r;
        });
        // A record open in the editor is replaced too, so the screen never
        // shows an older version than the one just stored.
        const open = s.currentRecordId ? records[s.currentRecordId] : null;
        return open ? { records, record: open } : { records };
      });
    }
    return result;
  },

  // Ported from switchTab()/switchListTab() in docs/js/app.js, which scroll
  // to the top on every tab change so a step opened mid-scroll on the
  // previous one doesn't land the user in the middle of the new one.
  switchTab: (tab) => {
    set({ currentTab: tab });
    window.scrollTo(0, 0);
  },
  switchListTab: (tab) => {
    set({ listTab: tab });
    window.scrollTo(0, 0);
  },

  askConfirm: (message, onConfirm, options) => set({ confirmRequest: { message, onConfirm, ...options } }),
  closeConfirm: () => set({ confirmRequest: null }),
  setRecordSearch: (v) => set({ recordSearch: v }),

  updateField: (path, value) => get().updateFields([[path, value]]),

  setConfirmedChecks: async (id, list) => {
    if (get().record?.meta.id === id) {
      get().updateField("meta.confirmedChecks", list);
      return;
    }
    const current = get().records[id];
    if (!current) return;
    const updated: HouseholdRecord = { ...current, meta: { ...current.meta, confirmedChecks: list } };
    await storage.saveRecord(updated); // stamps updatedAt, so the change uploads
    set((s) => ({ records: { ...s.records, [id]: updated } }));
  },

  updateFields: (changes) => {
    const current = get().record;
    if (!current) return;
    const updated = changes.reduce((rec, [path, value]) => setPathImmutable(rec, path, value), current);
    set((s) => ({
      record: updated,
      records: { ...s.records, [updated.meta.id]: updated },
      saveStatus: "saving",
    }));
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      storage.saveRecord(updated).then(() => {
        // Guards against a stale timer landing after the record was closed
        // or replaced by another edit's own timer.
        if (get().currentRecordId === updated.meta.id) set({ saveStatus: "saved", savedAt: new Date().toISOString() });
      });
    }, 400);
  },

  // Ported from doAddRow()/doRemoveRow() in docs/js/app.js. Removal asks for
  // confirmation there via showConfirmModal(); this reuses the same
  // ConfirmModal/askConfirm plumbing the rest of the shell already has.
  addRow: (schemaKey, arrPath) => {
    const current = get().record;
    if (!current) return;
    const schema = TABLE_SCHEMAS[schemaKey];
    const rows = (getPath<TableRow[]>(current, arrPath) || []).slice();
    rows.push(emptyRow(schema.columns));
    get().updateField(arrPath, rows);
  },
  removeRow: (arrPath, idx) => {
    get().askConfirm(t("confirm_remove_row", get().currentLang), () => {
      const current = get().record;
      if (!current) return;
      const rows = (getPath<TableRow[]>(current, arrPath) || []).slice();
      rows.splice(idx, 1);
      const unknown = unknownFieldsAfterRowRemoval(current.meta.unknownFields || [], arrPath, idx);
      get().updateFields([[arrPath, rows], ["meta.unknownFields", unknown]]);
    });
  },

  // Ported from toggleStepComplete() in docs/js/app.js. Kept on the record
  // (meta.completedSteps) rather than derived, since nothing in this form is
  // strictly required — completion is an explicit act, not inferred.
  toggleStepComplete: (tab) => {
    const current = get().record;
    if (!current) return;
    const done = Array.isArray(current.meta.completedSteps) ? current.meta.completedSteps : [];
    const next = done.includes(tab) ? done.filter((d) => d !== tab) : [...done, tab];
    get().updateField("meta.completedSteps", next);
  },

  toggleUnknown: (path) => {
    const current = get().record;
    if (!current) return;
    const list = current.meta.unknownFields || [];
    if (list.includes(path)) get().updateField("meta.unknownFields", list.filter((p) => p !== path));
    else get().updateFields([[path, ""], ["meta.unknownFields", [...list, path]]]);
  },

  // Retroactively folds the current record into an existing farmer's group
  // — for when a coach created a fresh record instead of using "Start new
  // season" and confirms findPotentialDuplicate()'s warning on Profile.
  linkToExistingFarmer: (farmerId) => {
    get().updateField("meta.farmerId", farmerId);
  },
}));
