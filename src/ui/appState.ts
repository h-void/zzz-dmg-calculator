import {
  BANGBOO_MAP,
  CHAR_MAP,
  PRESET_TEAMS,
  SC_CHARS,
  SC_WEPS,
  STAGE_BUFFS,
  STORAGE_WORKSPACE_KEY,
  WEP_LIST,
  deepClone
} from "../data/store";
import { ENDGAME_BOSS_PRESETS, STANDARD_DUMMY_ID, resolveMatchedEndgamePreset } from "../engine/endgameBenchmarks";
import { getDefaultBangbooStar, resolveScaledBangboo } from "../engine/simulator";
import { analyzeTimeline, generateSmartTimeline, makeDefaultSwapConfig } from "../engine/swapTimeline";
import type { AgentDef, PresetTeamDef, SlotConfig } from "../types";

export function makeDefaultSlot(
  cid: string,
  mOverride: number | null = null,
  widOverride: string | null = null,
  refOverride: number | null = null,
  fourPcOverride: string | null = null
): SlotConfig | null {
  const ch = CHAR_MAP[cid];
  if (!ch) return null;
  const wid = widOverride && SC_WEPS[widOverride] ? widOverride : SC_WEPS[ch.sig] ? ch.sig : WEP_LIST[0].id;
  const w = SC_WEPS[wid] || WEP_LIST[0];
  const m = mOverride !== null && mOverride !== undefined ? mOverride : ch.r === "A" ? 6 : 0;
  const ref = refOverride !== null && refOverride !== undefined ? refOverride : w.r === "S" ? 1 : 5;
  return {
    cid,
    m,
    wid,
    ref,
    fourPc: fourPcOverride || ch.def4pc || "啄木",
    twoPc: ch.def2pc || "折枝",
    buildMode: "auto",
    discAuto: true,
    d4: "CR",
    d5: "ELEM",
    d6: "ATK%",
    subAuto: true,
    subAllocMode: "optimal",
    rolls: 28,
    subRollCap: 18,
    sub: { CR: 10, CD: 10, "ATK%": 8 },
    activePieceIdx: 0,
    pieces: null,
    panel: null,
    uptime: 1.0,
    fourPcUptime: 1.0,
    wepUptime: 1.0,
    allowCrossWep: false,
    agentLv: 60,
    wepLv: 60,
    skillLv: 12,
    coreLv: 6,
    aaMode: "auto",
    potOverride: "auto",
    weightMode: "auto",
    weight: 1.0,
    mvMult: 1.0,
    stunShareOverride: null,
    customSharesEnabled: false,
    customShares: null,
    customAnomSplitEnabled: false,
    customAnomSplit: null,
    slotExtra: {
      atk_pct: 0,
      atk_flat: 0,
      hp_pct: 0,
      def_pct: 0,
      sheer: 0,
      cr: 0,
      cd: 0,
      dmg: 0,
      def_shred: 0,
      pen: 0,
      res_shred: 0,
      ap: 0,
      anom_dmg: 0,
      lac_dmg: 0,
      final_mult: 0
    }
  };
}

export function makeDefaultElemResMap(): Record<string, number> {
  return {
    Physical: 0,
    Fire: 0,
    Ice: 0,
    Electric: 0,
    Ether: 0,
    Wind: 0,
    Lumiflux: 0
  };
}

export const WORKSPACE_SCHEMA_VERSION = 2;

export type StudioViewTab = "build" | "enka" | "timeline" | "diag" | "eval" | "rank" | "planner" | "env" | "wiki" | "all";

export interface WorkbenchAppState {
  schemaVersion?: number;
  lang: "zh" | "en" | "ja";
  theme: "dark" | "light";
  studioView: StudioViewTab;
  outputRailPinned: boolean;
  pickerCollapsed: boolean;
  enkaPanelOpen: boolean;
  enkaSubTab?: "showcase" | "warehouse" | "farming";
  warehouseTargetSlot?: number;
  warehouseWeightMode?: "weighted" | "uniform";
  plannerScenario?: "da_cur_3" | "da_cur_4" | "shiyu_cur_3" | "da_next_3" | "shiyu_next_3" | "da_arc_341";
  plannerObjective?: "max_total" | "max_min" | "threshold_clear";
  plannerUseOwned?: boolean;
  plannerUseVault?: boolean;
  plannerReqAA?: boolean;
  plannerF2PWep?: boolean;
  onboardingDismissed?: boolean;
  timelineDirty?: boolean;
  timelineStale?: boolean;
  pickerTab: "presets" | "manual" | "finder" | "guide";
  presetCat: string;
  manualTargetSlot: number;
  manualRoleFilter: string;
  manualElemFilter: string;
  manualSearch: string;
  finderAnchor: string;
  finderSearch: string;
  finderRoleFilter: string;
  finderElemFilter: string;
  finderReqAA: boolean;
  finderF2PWep: boolean;
  finderUseVault: boolean;
  finderMaxGold: number;
  ownedChars: string[];
  knownRosterIds?: string[];
  slotSheetOpen?: [boolean, boolean, boolean];
  slotAdvOpen?: [boolean, boolean, boolean];
  slotTuneOpen?: [boolean, boolean, boolean];
  evalSlotIdx: number;
  evalTab: "weapons" | "mindscapes" | "roi" | "discs" | "matrix";
  evalARef: number;
  evalIncludeRef: boolean;
  rankGoldMin?: number;
  rankGoldMax?: number;
  rankGoldBucket?: string;
  rankGoldMode?: "exact" | "max";
  rankLimitedS?: "all" | "with" | "without";
  rankViewMode?: "perCarry" | "allTeams";
  rankRoleFilter?: string;
  rankElemFilter?: string;
  rankSearch?: string;
  rankSortBy?: "dps" | "dpr" | "efficiency";
  optIncludeWeapon?: boolean;
  optWeaponFourStarOnly?: boolean;
  autoSnapTimeline: boolean;
  selectedBlockId: string | null;
  timelineBlocks: any[];
  snapshots: Array<any | null>;
  slots: Array<SlotConfig | null>;
  env: any;
}

export function makeInitialState(): WorkbenchAppState {
  const defPreset = PRESET_TEAMS[0];
  const slots = [0, 1, 2].map((i) => {
    const sp = defPreset?.slots?.[i];
    return sp ? makeDefaultSlot(sp[0], sp[1], sp[2], sp[3], sp[4]) : null;
  });
  if (slots[1]?.cid === "1311" && slots[2]?.cid === "1031") {
    slots[1].fourPc = "静听";
    slots[2].fourPc = "月光";
  }
  const allRosterIds = SC_CHARS.map((c) => c.id);
  return {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    lang: "zh",
    theme: "light",
    studioView: "build",
    outputRailPinned: false,
    pickerCollapsed: true,
    enkaPanelOpen: false,
    enkaSubTab: "showcase",
    warehouseTargetSlot: 0,
    warehouseWeightMode: "weighted",
    plannerScenario: "da_cur_3",
    plannerObjective: "max_total",
    plannerUseOwned: true,
    plannerUseVault: true,
    plannerReqAA: true,
    plannerF2PWep: false,
    onboardingDismissed: false,
    timelineDirty: false,
    timelineStale: false,
    pickerTab: "presets",
    presetCat: "ALL",
    manualTargetSlot: 0,
    manualRoleFilter: "ALL",
    manualElemFilter: "ALL",
    manualSearch: "",
    finderAnchor: "1091",
    finderSearch: "",
    finderRoleFilter: "ALL",
    finderElemFilter: "ALL",
    finderReqAA: true,
    finderF2PWep: false,
    finderUseVault: true,
    finderMaxGold: 99,
    ownedChars: allRosterIds,
    knownRosterIds: [...allRosterIds],
    slotSheetOpen: [false, false, false],
    slotAdvOpen: [false, false, false],
    slotTuneOpen: [false, false, false],
    evalSlotIdx: 0,
    evalTab: "weapons",
    evalARef: 5,
    evalIncludeRef: false,
    rankGoldMin: 0,
    rankGoldMax: 36,
    rankGoldBucket: "all",
    rankGoldMode: "exact",
    rankLimitedS: "all",
    rankViewMode: "perCarry",
    rankRoleFilter: "ALL",
    rankElemFilter: "ALL",
    rankSearch: "",
    rankSortBy: "dps",
    optIncludeWeapon: true,
    optWeaponFourStarOnly: false,
    autoSnapTimeline: true,
    selectedBlockId: null,
    timelineBlocks: [],
    snapshots: [null, null, null, null],
    slots,
    env: {
      metricMode: "dps",
      bangbooId: defPreset?.bangboo || "b_snap",
      bangbooStar: getDefaultBangbooStar(BANGBOO_MAP[defPreset?.bangboo || "b_snap"]),
      includeBangbooDmg: true,
      swapMode: "standard",
      swapConfig: makeDefaultSwapConfig("standard"),
      timelineCoupled: false,
      timelineAnalysis: null,
      timelineCids: [],
      stageId: "none",
      stageBuffs: deepClone(STAGE_BUFFS.none),
      enemyDef: 953,
      enemyRes: 0,
      elemResMap: makeDefaultElemResMap(),
      stunMultBase: 1.5,
      stunPhysicsMode: "physics",
      stunShare: null,
      dazeThreshold: 4200,
      stunDurationBase: 12.0,
      anomThresholdScale: 1.0,
      disorderSec: 7.0,
      miasmaFactor: 1.0,
      highAggro: false,
      rollBudget: 28,
      subRollCap: 18,
      potAwakening: true,
      er2pcCountsInit: true,
      daOpsScore: 5000,
      activeEndgameId: STANDARD_DUMMY_ID,
      bossRoomMods: null
    }
  };
}

export const appStore: {
  state: WorkbenchAppState;
  lastSimResult: any;
} = {
  state: makeInitialState(),
  lastSimResult: null
};

let refreshHandler: (() => void) | null = null;
let storageWarnHandler: ((msg: string) => void) | null = null;
let storageQuotaWarned = false;
let loadedFromStorageFlag = false;

export function registerRefreshHandler(fn: () => void): void {
  refreshHandler = fn;
}

export function registerStorageWarningHandler(fn: (msg: string) => void): void {
  storageWarnHandler = fn;
}

export function hasLoadedSavedWorkspace(): boolean {
  return loadedFromStorageFlag;
}

export function triggerRefreshUI(): void {
  if (refreshHandler) refreshHandler();
}

// ============================================================================
// Global Undo Stack (up to 20 snapshots, lightweight without derived caches)
// ============================================================================
interface UndoEntry {
  label: string;
  slots: Array<SlotConfig | null>;
  env: any;
  timelineBlocks: any[];
  selectedBlockId: string | null;
  timelineDirty: boolean;
  timelineStale: boolean;
  ownedChars: string[];
  snapshots: Array<any | null>;
}

const MAX_UNDO_STACK = 20;
const undoStack: UndoEntry[] = [];

function stripDerivedEnv(env: any): any {
  const copy = deepClone(env || {});
  delete copy.timelineAnalysis;
  delete copy.timelineBlocks;
  return copy;
}

export function pushUndoSnapshot(label: string): void {
  const st = appStore.state;
  undoStack.push({
    label,
    slots: deepClone(st.slots),
    env: stripDerivedEnv(st.env),
    timelineBlocks: deepClone(st.timelineBlocks || []),
    selectedBlockId: st.selectedBlockId || null,
    timelineDirty: Boolean(st.timelineDirty),
    timelineStale: Boolean(st.timelineStale),
    ownedChars: [...(st.ownedChars || [])],
    snapshots: deepClone((st.snapshots || [null, null, null, null]).map((sn) => {
      if (!sn) return null;
      const c = deepClone(sn);
      if (c.env) {
        delete c.env.timelineAnalysis;
        delete c.env.timelineBlocks;
      }
      return c;
    }))
  });
  if (undoStack.length > MAX_UNDO_STACK) {
    undoStack.shift();
  }
}

export function canUndo(): boolean {
  return undoStack.length > 0;
}

export function getLastUndoLabel(): string | null {
  return undoStack.length > 0 ? undoStack[undoStack.length - 1].label : null;
}

export function undoLastAction(): { label: string } | null {
  const entry = undoStack.pop();
  if (!entry) return null;
  const st = appStore.state;
  st.slots = deepClone(entry.slots);
  st.env = {
    ...st.env,
    ...deepClone(entry.env),
    timelineAnalysis: null
  };
  st.timelineBlocks = deepClone(entry.timelineBlocks);
  st.selectedBlockId = entry.selectedBlockId;
  st.timelineDirty = entry.timelineDirty;
  st.timelineStale = entry.timelineStale;
  st.ownedChars = [...entry.ownedChars];
  st.snapshots = deepClone(entry.snapshots);
  return { label: entry.label };
}

function buildPersistableWorkspace(): Record<string, any> {
  const st = appStore.state;
  const compactEnv = stripDerivedEnv(st.env);
  const compactSnapshots = (st.snapshots || [null, null, null, null]).map((sn) => {
    if (!sn) return null;
    const copy = deepClone(sn);
    if (copy.env) {
      delete copy.env.timelineAnalysis;
      delete copy.env.timelineBlocks;
    }
    return copy;
  });
  return {
    ...st,
    env: compactEnv,
    snapshots: compactSnapshots
  };
}

let pendingSaveTimer: ReturnType<typeof setTimeout> | null = null;
let saveFlushBound = false;

export function flushPendingWorkspaceSave(): boolean {
  if (pendingSaveTimer !== null) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
    return saveWorkspaceToStorage();
  }
  return true;
}

export function scheduleSaveWorkspace(delayMs = 220): void {
  if (typeof localStorage === "undefined") return;
  if (!saveFlushBound && typeof window !== "undefined") {
    saveFlushBound = true;
    window.addEventListener("pagehide", () => {
      flushPendingWorkspaceSave();
    });
    window.addEventListener("beforeunload", () => {
      flushPendingWorkspaceSave();
    });
  }
  if (pendingSaveTimer !== null) {
    clearTimeout(pendingSaveTimer);
  }
  pendingSaveTimer = setTimeout(() => {
    pendingSaveTimer = null;
    saveWorkspaceToStorage();
  }, delayMs);
}

export function saveWorkspaceToStorage(): boolean {
  if (pendingSaveTimer !== null) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  try {
    if (typeof localStorage === "undefined") return true;
    localStorage.setItem(STORAGE_WORKSPACE_KEY, JSON.stringify(buildPersistableWorkspace()));
    storageQuotaWarned = false;
    return true;
  } catch {
    if (!storageQuotaWarned && storageWarnHandler) {
      storageQuotaWarned = true;
      storageWarnHandler("⚠ 浏览器本地存储空间已满，当前修改未能自动保存！建议清理多余快照或导出 JSON 备份。");
    }
    return false;
  }
}

const LEGACY_ENDGAME_ID_MAP: Record<string, string> = {
  da_v33_cur_1: "da_v34_cur_1",
  da_v33_cur_2: "da_v34_cur_2",
  da_v33_cur_3: "da_v34_cur_3",
  shiyu_v33_p3_a: "shiyu_v333_r1",
  shiyu_v33_p3_b: "shiyu_v333_r2",
  shiyu_v34_p1_a: "shiyu_v333_r1",
  shiyu_v34_p1_b: "shiyu_v333_r2",
  da_v33_next_1: "da_v34_next_1"
};

export const LEGACY_BANGBOO_ID_MAP: Record<string, string> = {
  b_zephyr: "b_ultrajake",
  b_prism: "b_ariel"
};

export function migrateLegacyBangbooId(rawId: unknown): string {
  if (typeof rawId !== "string" || !rawId) return "";
  return LEGACY_BANGBOO_ID_MAP[rawId] || rawId;
}

function safeFinite(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Normalize & migrate any raw workspace object (from localStorage or JSON import).
 */
export function normalizeWorkspaceState(parsed: any): WorkbenchAppState {
  const base = makeInitialState();
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.slots)) {
    return base;
  }
  const allRosterIds = SC_CHARS.map((c) => c.id);

  // Migrate activeEndgameId from legacy v3.3 presets or invalid IDs
  const rawEndgameId = String(parsed.env?.activeEndgameId || "");
  const mappedEndgameId = LEGACY_ENDGAME_ID_MAP[rawEndgameId] || rawEndgameId;
  const candidateEndgameId = ENDGAME_BOSS_PRESETS.some((p) => p.id === mappedEndgameId)
    ? mappedEndgameId
    : "";

  // Migrate ownedChars for returning users so newly added patch agents are included
  let mergedOwned = Array.isArray(parsed.ownedChars)
    ? parsed.ownedChars.filter((id: unknown): id is string => typeof id === "string" && Boolean(CHAR_MAP[id]))
    : [...allRosterIds];
  if (Array.isArray(parsed.knownRosterIds)) {
    const prevKnown = new Set<string>(parsed.knownRosterIds);
    const newlyAdded = allRosterIds.filter((id) => !prevKnown.has(id));
    if (newlyAdded.length > 0 && mergedOwned.length >= Math.floor(prevKnown.size * 0.8)) {
      mergedOwned = Array.from(new Set([...mergedOwned, ...newlyAdded]));
    }
  } else if (mergedOwned.length >= Math.max(1, allRosterIds.length - 5)) {
    // Pre-v3.4.1 full-roster saves (e.g. 62/62 v3.3 agents) automatically unlock new v3.4 agents
    mergedOwned = Array.from(new Set([...mergedOwned, ...allRosterIds]));
  }

  const rawEnv = parsed.env || {};
  const validStageId = rawEnv.stageId && STAGE_BUFFS[rawEnv.stageId] ? rawEnv.stageId : "none";
  const safeResMap = makeDefaultElemResMap();
  if (rawEnv.elemResMap && typeof rawEnv.elemResMap === "object") {
    for (const k of Object.keys(safeResMap)) {
      if (rawEnv.elemResMap[k] !== undefined) {
        safeResMap[k] = safeFinite(rawEnv.elemResMap[k], -0.6, 0.8, 0);
      }
    }
  }

  const validPickerTab = ["presets", "manual", "finder"].includes(parsed.pickerTab)
    ? parsed.pickerTab
    : "presets";

  const prevSchemaVersion = Number(parsed.schemaVersion) || 0;
  let migratedDaOpsScore = Math.round(safeFinite(rawEnv.daOpsScore, 0, 5000, 5000));
  if (prevSchemaVersion < 2 && migratedDaOpsScore === 4000) {
    // Legacy pre-v3.4.1 saves persisted the old 4000 default; upgrade once to full 5000 ops score.
    migratedDaOpsScore = 5000;
  }

  const migratedRawBb = migrateLegacyBangbooId(rawEnv.bangbooId);
  const validBangbooId = migratedRawBb && BANGBOO_MAP[migratedRawBb] ? migratedRawBb : base.env.bangbooId;

  const next: WorkbenchAppState = {
    ...base,
    ...parsed,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    pickerTab: validPickerTab,
    ownedChars: mergedOwned,
    knownRosterIds: allRosterIds,
    outputRailPinned: Boolean(parsed.outputRailPinned),
    onboardingDismissed: Boolean(parsed.onboardingDismissed),
    optIncludeWeapon: parsed.optIncludeWeapon !== undefined ? Boolean(parsed.optIncludeWeapon) : true,
    optWeaponFourStarOnly: Boolean(parsed.optWeaponFourStarOnly),
    timelineDirty: Boolean(parsed.timelineDirty),
    timelineStale: Boolean(parsed.timelineStale),
    slotSheetOpen: Array.isArray(parsed.slotSheetOpen)
      ? [Boolean(parsed.slotSheetOpen[0]), Boolean(parsed.slotSheetOpen[1]), Boolean(parsed.slotSheetOpen[2])]
      : [false, false, false],
    slotAdvOpen: Array.isArray(parsed.slotAdvOpen)
      ? [Boolean(parsed.slotAdvOpen[0]), Boolean(parsed.slotAdvOpen[1]), Boolean(parsed.slotAdvOpen[2])]
      : [false, false, false],
    slotTuneOpen: Array.isArray(parsed.slotTuneOpen)
      ? [Boolean(parsed.slotTuneOpen[0]), Boolean(parsed.slotTuneOpen[1]), Boolean(parsed.slotTuneOpen[2])]
      : [false, false, false],
    snapshots: Array.isArray(parsed.snapshots)
      ? [0, 1, 2, 3].map((i) => {
          const sn = parsed.snapshots[i];
          if (!sn) return null;
          if (sn.env?.bangbooId) {
            const migratedSnBb = migrateLegacyBangbooId(sn.env.bangbooId);
            if (migratedSnBb !== sn.env.bangbooId && BANGBOO_MAP[migratedSnBb]) {
              return { ...sn, env: { ...sn.env, bangbooId: migratedSnBb } };
            }
          }
          return sn;
        })
      : [null, null, null, null],
    env: {
      ...base.env,
      ...rawEnv,
      bangbooId: validBangbooId,
      bangbooStar: (() => {
        const defStar = getDefaultBangbooStar(BANGBOO_MAP[validBangbooId]);
        return rawEnv.bangbooStar !== undefined
          ? Math.round(safeFinite(rawEnv.bangbooStar, 1, 5, defStar))
          : defStar;
      })(),
      stageId: validStageId,
      stageBuffs: deepClone(STAGE_BUFFS[validStageId]),
      enemyDef: safeFinite(rawEnv.enemyDef, 50, 4000, 953),
      stunMultBase: safeFinite(rawEnv.stunMultBase, 1.0, 3.0, 1.5),
      dazeThreshold: safeFinite(rawEnv.dazeThreshold, 1500, 10000, 4200),
      stunDurationBase: safeFinite(rawEnv.stunDurationBase, 5, 25, 12),
      anomThresholdScale: safeFinite(rawEnv.anomThresholdScale, 0.5, 2.5, 1.0),
      disorderSec: safeFinite(rawEnv.disorderSec, 0, 10, 7.0),
      miasmaFactor: safeFinite(rawEnv.miasmaFactor, 0.2, 1.0, 1.0),
      rollBudget: Math.round(safeFinite(rawEnv.rollBudget, 10, 42, 28)),
      daOpsScore: migratedDaOpsScore,
      activeEndgameId: candidateEndgameId,
      elemResMap: safeResMap,
      swapConfig: {
        ...makeDefaultSwapConfig(rawEnv.swapMode || "standard"),
        ...(rawEnv.swapConfig || {})
      }
    }
  };
  const matchedPreset = resolveMatchedEndgamePreset(next.env);
  next.env.activeEndgameId = matchedPreset?.id || "";
  next.env.bossRoomMods = matchedPreset?.roomMods ? deepClone(matchedPreset.roomMods) : null;

  next.slots = [0, 1, 2].map((i) => {
    const s = parsed.slots[i];
    if (!s || !s.cid || !CHAR_MAP[s.cid]) return null;
    const def = makeDefaultSlot(s.cid)!;
    const resolvedSubMode =
      s.subAllocMode || (s.subAuto === false ? "custom" : "optimal");
    const validWid = s.wid && SC_WEPS[s.wid] ? s.wid : def.wid;
    return {
      ...def,
      ...s,
      wid: validWid,
      m: Math.round(safeFinite(s.m, 0, 6, def.m)),
      ref: Math.round(safeFinite(s.ref, 1, 5, def.ref)),
      agentLv: Math.round(safeFinite(s.agentLv, 1, 60, 60)),
      wepLv: Math.round(safeFinite(s.wepLv, 1, 60, 60)),
      skillLv: Math.round(safeFinite(s.skillLv, 1, 12, 12)),
      coreLv: Math.round(safeFinite(s.coreLv, 0, 6, 6)),
      rolls: Math.round(safeFinite(s.rolls, 0, 45, 28)),
      subRollCap: Math.round(safeFinite(s.subRollCap, 4, 36, 18)),
      uptime: safeFinite(s.uptime, 0.2, 1.0, 1.0),
      fourPcUptime: safeFinite(s.fourPcUptime, 0, 1.0, 1.0),
      wepUptime: safeFinite(s.wepUptime, 0, 1.0, 1.0),
      mvMult: safeFinite(s.mvMult, 0.2, 3.0, 1.0),
      weight: safeFinite(s.weight, 0, 2.5, 1.0),
      subAllocMode: resolvedSubMode,
      subAuto: resolvedSubMode !== "custom",
      slotExtra: { ...def.slotExtra, ...(s.slotExtra || {}) }
    };
  });

  return next;
}

export function loadWorkspaceFromStorage(): void {
  try {
    if (typeof localStorage === "undefined") return;
    const raw = localStorage.getItem(STORAGE_WORKSPACE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.slots)) return;
    const needsMigrationSave = (Number(parsed.schemaVersion) || 0) < WORKSPACE_SCHEMA_VERSION;
    appStore.state = normalizeWorkspaceState(parsed);
    loadedFromStorageFlag = true;
    if (needsMigrationSave) {
      saveWorkspaceToStorage();
    }
  } catch {
    // Ignore malformed storage
  }
}

export function fmtNum(v: unknown): string {
  const n = Math.round(Number(v) || 0);
  return n.toLocaleString("en-US");
}

export function fmtWan(v: unknown): string {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 100000000) return `${(n / 100000000).toFixed(2)}亿`;
  if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(1)}万`;
  return fmtNum(n);
}

export function fmtPct(v: unknown, digits = 1): string {
  return `${((Number(v) || 0) * 100).toFixed(digits)}%`;
}

export function getActiveMembersForUI(): Array<{
  slotIdx: number;
  ch: AgentDef;
  m: number;
  cfg: SlotConfig;
}> {
  const out: Array<{ slotIdx: number; ch: AgentDef; m: number; cfg: SlotConfig }> = [];
  appStore.state.slots.forEach((sl, slotIdx) => {
    if (!sl || !sl.cid || !CHAR_MAP[sl.cid]) return;
    out.push({ slotIdx, ch: CHAR_MAP[sl.cid], m: sl.m ?? 0, cfg: sl });
  });
  return out;
}

export function ensureTimelineInitialized(forceRegen = false): void {
  const { state } = appStore;
  const active = getActiveMembersForUI();
  const curKey = active.map((x) => x.ch.id).join(",");
  const prevKey = (state.env.timelineCids || []).join(",");
  const hasBlocks = Array.isArray(state.timelineBlocks) && state.timelineBlocks.length > 0;
  const squadChanged = curKey !== prevKey;

  if (forceRegen || !hasBlocks || (squadChanged && !state.timelineDirty)) {
    state.timelineBlocks = generateSmartTimeline(active, state.env.swapConfig, state.env);
    state.env.timelineCids = active.map((x) => x.ch.id);
    state.selectedBlockId = state.timelineBlocks[0]?.id || null;
    state.timelineDirty = false;
    state.timelineStale = false;
  } else if (squadChanged && state.timelineDirty) {
    // Preserve manually edited timeline; flag stale so user can regenerate explicitly
    state.timelineStale = true;
  }
  state.env.timelineBlocks = state.timelineBlocks;
  const bb = state.env.bangbooId
    ? resolveScaledBangboo(BANGBOO_MAP[state.env.bangbooId], state.env.bangbooStar)
    : null;
  state.env.timelineAnalysis = analyzeTimeline(state.timelineBlocks, active, state.env, bb);
}

export function snapTimelineSequential(blocks: any[]): void {
  let cursor = 0.0;
  blocks.forEach((b) => {
    b.startSec = Number(cursor.toFixed(2));
    const sw = Math.max(0.15, Math.min(Number(b.totalDur) || 1.0, Number(b.swapDur) || 1.0));
    b.swapDur = Number(sw.toFixed(2));
    cursor = Number((cursor + b.swapDur).toFixed(2));
  });
}

export function preventDuplicateSupportAuraSets(): void {
  const { state } = appStore;
  const s1 = state.slots[1];
  const s2 = state.slots[2];
  if (
    s1?.cid &&
    s2?.cid &&
    s1.fourPc === s2.fourPc &&
    ["月光", "静听", "山大王", "赤翼", "雪兔", "原始", "摇摆"].includes(s1.fourPc)
  ) {
    if (s1.cid === "1311") {
      s1.fourPc = "静听";
      s2.fourPc = "月光";
    } else if (s2.cid === "1311") {
      s2.fourPc = "静听";
      s1.fourPc = "月光";
    } else if (s1.fourPc === "赤翼") {
      s2.fourPc = CHAR_MAP[s2.cid]?.wt === "Stun" ? "山大王" : "摇摆";
    } else if (s1.fourPc === "雪兔") {
      s2.fourPc = "原始";
    }
  }
}

export interface SlotExpertOverrideSummary {
  count: number;
  tags: string[];
}

export function countSlotExpertOverrides(sl: SlotConfig | null | undefined): SlotExpertOverrideSummary {
  if (!sl) return { count: 0, tags: [] };
  const tags: string[] = [];
  if ((sl.agentLv ?? 60) !== 60) tags.push(`Lv.${sl.agentLv}`);
  if ((sl.skillLv ?? 12) !== 12) tags.push(`技Lv.${sl.skillLv}`);
  if ((sl.coreLv ?? 6) !== 6) tags.push(`核心${sl.coreLv}`);
  if ((sl.wepLv ?? 60) !== 60) tags.push(`武Lv.${sl.wepLv}`);
  if (Math.abs((sl.uptime ?? 1.0) - 1.0) > 0.005) tags.push(`拐${Math.round((sl.uptime ?? 1) * 100)}%`);
  if (Math.abs((sl.fourPcUptime ?? 1.0) - 1.0) > 0.005) tags.push(`4件${Math.round((sl.fourPcUptime ?? 1) * 100)}%`);
  if (Math.abs((sl.wepUptime ?? 1.0) - 1.0) > 0.005) tags.push(`武效${Math.round((sl.wepUptime ?? 1) * 100)}%`);
  if ((sl.aaMode || "auto") !== "auto") tags.push(sl.aaMode === "on" ? "强开AA" : "强关AA");
  if (sl.weightMode === "manual") tags.push(`权重${sl.weight}`);
  if (Math.abs((sl.mvMult ?? 1.0) - 1.0) > 0.005) tags.push(`倍率×${sl.mvMult}`);
  if ((sl.subRollCap ?? 18) !== 18) tags.push(`上限${sl.subRollCap}`);
  if (sl.allowCrossWep) tags.push("跨职音擎");
  if (sl.customSharesEnabled) tags.push("自定义占比");
  const se = sl.slotExtra || {};
  const extraKeys = [
    "atk_pct",
    "atk_flat",
    "cr",
    "cd",
    "dmg",
    "def_shred",
    "pen",
    "res_shred",
    "ap",
    "final_mult"
  ] as const;
  let extraCount = 0;
  for (const k of extraKeys) {
    if (Math.abs(Number((se as any)[k]) || 0) > 1e-6) extraCount++;
  }
  if (extraCount > 0) tags.push(`补正×${extraCount}`);
  return { count: tags.length, tags };
}

export function resetSlotExpertOverrides(sl: SlotConfig): void {
  sl.agentLv = 60;
  sl.skillLv = 12;
  sl.coreLv = 6;
  sl.wepLv = 60;
  sl.uptime = 1.0;
  sl.fourPcUptime = 1.0;
  sl.wepUptime = 1.0;
  sl.aaMode = "auto";
  sl.weightMode = "auto";
  sl.weight = 1.0;
  sl.mvMult = 1.0;
  sl.subRollCap = 18;
  sl.allowCrossWep = false;
  sl.customSharesEnabled = false;
  sl.customShares = null;
  sl.slotExtra = {
    atk_pct: 0,
    atk_flat: 0,
    cr: 0,
    cd: 0,
    dmg: 0,
    def_shred: 0,
    pen: 0,
    res_shred: 0,
    ap: 0,
    final_mult: 0
  };
}

export function assignCharacterToSlot(slotIdx: number, cid: string | null): void {
  const { state } = appStore;
  const existingIdx =
    cid && CHAR_MAP[cid]
      ? state.slots.findIndex((s, i) => i !== slotIdx && s?.cid === cid)
      : -1;
  pushUndoSnapshot(
    existingIdx >= 0 && cid && CHAR_MAP[cid]
      ? `互换 ${existingIdx + 1}号位 ↔ ${slotIdx + 1}号位 (${CHAR_MAP[cid].n})`
      : cid && CHAR_MAP[cid]
      ? `更换 ${slotIdx + 1}号位 → ${CHAR_MAP[cid].n}`
      : `清空 ${slotIdx + 1}号位`
  );
  if (!cid || !CHAR_MAP[cid]) {
    state.slots[slotIdx] = null;
  } else if (existingIdx >= 0) {
    // Swap slots when picking an agent already deployed in another slot (preserves builds & avoids duplicates)
    const tmp = state.slots[slotIdx];
    state.slots[slotIdx] = state.slots[existingIdx];
    state.slots[existingIdx] = tmp;
  } else {
    state.slots[slotIdx] = makeDefaultSlot(cid);
  }
  preventDuplicateSupportAuraSets();
  if (state.timelineDirty) {
    state.timelineStale = true;
    ensureTimelineInitialized(false);
  } else {
    ensureTimelineInitialized(true);
  }
  triggerRefreshUI();
}

export function applyPresetTeam(preset: PresetTeamDef | undefined): void {
  if (!preset) return;
  const { state } = appStore;
  pushUndoSnapshot(`套用配队：${preset.name}`);
  if (preset.fullSlots && Array.isArray(preset.fullSlots)) {
    state.slots = [0, 1, 2].map((i) => (preset.fullSlots?.[i] ? deepClone(preset.fullSlots[i]) : null));
  } else {
    state.slots = [0, 1, 2].map((i) => {
      const sp = preset.slots?.[i];
      if (!sp || !CHAR_MAP[sp[0]]) return null;
      return makeDefaultSlot(sp[0], sp[1], sp[2], sp[3], sp[4]);
    });
    if (
      state.slots[1]?.cid === "1311" &&
      state.slots[2]?.cid &&
      CHAR_MAP[state.slots[2].cid]?.wt === "Support" &&
      !preset.slots[2]?.[4]
    ) {
      state.slots[1].fourPc = "静听";
      state.slots[2].fourPc = "月光";
    }
  }
  if (preset.bangboo && BANGBOO_MAP[preset.bangboo]) {
    state.env.bangbooId = preset.bangboo;
    state.env.bangbooStar = getDefaultBangbooStar(BANGBOO_MAP[preset.bangboo]);
  }
  if (preset.swapConfig) {
    state.env.swapConfig = deepClone(preset.swapConfig);
  }
  if (state.timelineDirty) {
    state.timelineStale = true;
    ensureTimelineInitialized(false);
  } else {
    ensureTimelineInitialized(true);
  }
  triggerRefreshUI();
}
