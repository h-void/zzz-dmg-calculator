import {
  BANGBOOS,
  BANGBOO_MAP,
  CHAR_MAP,
  DISC_SETS,
  PRESET_TEAMS,
  SC_CHARS,
  SC_WEPS,
  STAGE_BUFFS,
  UNIVERSAL_SHELLS,
  WEP_LIST,
  customDB,
  deepClone,
  getRegistryVersion,
  rebuildDataMaps,
  saveCustomDBToStorage
} from "../data/store";
import {
  ALL_ELEMENTS,
  ALL_SPECIALTIES,
  CHART_COLORS,
  CORE_LABELS,
  DISC_MAIN_LONG_ZH,
  DISC_MAIN_ZH,
  DISC_SLOT4_MAINS,
  DISC_SLOT5_MAINS,
  DISC_SLOT6_MAINS,
  DISC_SUB_META,
  SN_ZH,
  SUBPART_LABELS,
  escHtml,
  fmtDiscZh
} from "../engine/constants";
import {
  ELEM_ACCENT_HEX,
  getAgentAccentHex,
  getAgentPortraitStyleAttr,
  getAgentSplashUrl,
  getAgentFullArtUrl,
  getElemAccentHex,
  renderAgentAvatar,
  renderBangbooAvatar,
  renderDiscVinyl,
  renderWeaponThumb
} from "../data/enkaAssets";
import {
  type CritRollRequirement,
  analyzeTeamGoldCost,
  buildDefaultSixPieces,
  calcLimitedGold,
  computeCritRollRequirement,
  computeMindscapeLadder,
  computeNextGoldROI,
  findViableTeams,
  formatTeamGoldTooltip,
  getDefaultBangbooStar,
  optimizeTeamDiscsGlobal,
  optimizeWeaponForSlot,
  rankDiscSetsForSlot,
  rankWeaponsForSlot,
  resolveScaledBangboo,
  resolveSubAllocMode,
  simulateTeamV2
} from "../engine/simulator";
import type { GlobalDiscOptResult, SlotConfig, SlotWeaponOptResult } from "../types";
import {
  ARCHETYPE_LABELS,
  SAFETY_LABELS,
  SWAP_PRESETS,
  analyzeTimeline,
  calcSwapSecForMove,
  evalSwapCancelEngine,
  getCharSwapProfile,
  getMovePoolForChar,
  makeDefaultSwapConfig
} from "../engine/swapTimeline";
import {
  BOSS_ARCHETYPES,
  type TeamDilutionAnalysis,
  analyzeTeamDilution
} from "../engine/dilutionEngine";
import { evaluateTimelineBlockDetail, getMoveCatLabelZh } from "../engine/blockInspector";
import {
  type CeilingAndSensitivityResult,
  evaluateTheoreticalCeilingAndSensitivity
} from "../engine/actionStateMachine";
import { type GoldMatrixResult, computeGoldMatrix } from "../engine/goldMatrix";
import {
  ENDGAME_BOSS_PRESETS,
  STANDARD_DUMMY_ID,
  type EndgameBossPreset,
  type EndgameSquadMeta,
  applyEndgamePresetToEnv,
  buildEndgameSquadMeta,
  buildEnvPatchForEndgamePreset,
  estimateEndgamePerformance,
  resolveBossMechanicPhases,
  resolveMatchedEndgamePreset
} from "../engine/endgameBenchmarks";
import { enkaVault, mergeDiscsIntoPool, saveEnkaVaultToStorage } from "../enka/client";
import {
  getEffectiveSubWeightsForAgent,
  gradeSixPiecesTotal,
  scoreSixPiecesForAgent
} from "../enka/mappings";
import { syncedRecordToSlotConfig } from "../enka/parser";
import { type LangCode, localizeDOM, localizeDocumentTitle, translateText } from "../i18n";
import {
  WorkerCancelledError,
  runDilutionInWorker,
  runEvalCenterTabInWorker,
  runGoldMatrixInWorker,
  runSwapPresetComparisonsInWorker,
  runWorkerFindViableTeams,
  runWorkerOptimizeSlotWeapon,
  runWorkerOptimizeTeamDiscsGlobal,
  updatePerfBadge
} from "../worker/workerClient";
import {
  type StudioViewTab,
  applyPresetTeam,
  appStore,
  assignCharacterToSlot,
  canUndo,
  countSlotExpertOverrides,
  ensureTimelineInitialized,
  fmtNum,
  fmtWan,
  getActiveMembersForUI,
  getLastUndoLabel,
  hasLoadedSavedWorkspace,
  loadWorkspaceFromStorage,
  makeDefaultElemResMap,
  makeDefaultSlot,
  makeInitialState,
  normalizeWorkspaceState,
  pushUndoSnapshot,
  registerRefreshHandler,
  registerStorageWarningHandler,
  resetSlotExpertOverrides,
  saveWorkspaceToStorage,
  scheduleSaveWorkspace,
  snapTimelineSequential,
  undoLastAction
} from "./appState";
import { buildAgentSearchMeta, isAgentPickerOpen, openAgentPickerModal } from "./agentPicker";
import {
  isEquipmentPickerOpen,
  openBangbooPickerModal,
  openWeaponPickerModal
} from "./equipmentPicker";
import { openCustomWorkshop, requestCloseCustomWorkshop } from "./customWorkshop";
import { applyLeaderboardEntryToWorkbench, renderDpsLeaderboardSection } from "./dpsLeaderboardPanel";
import { getVaultSyncedSlotsMap, optimizeSlotFromVaultPool, renderEnkaPanel } from "./enkaPanel";
import { renderMechanicsWikiSection, setWikiTab } from "./mechanicsWiki";
import {
  closeMetaModal,
  copyCurrentShareUrl,
  decodeAndApplyShareCode,
  openMetaModal,
  previewShareCode,
  showStudioToast
} from "./shareAndMeta";
import {
  cancelPendingScrollGuard,
  morphContainerHtml,
  runWithPreservedScroll,
  yieldAfterPaint
} from "./scrollGuard";
import {
  announceStatus,
  attachFocusTrap,
  bindTablistKeyboard,
  clampNum,
  focusFirstIn,
  isStudioDialogOpen,
  restoreFocusSafe,
  showStudioConfirm,
  showStudioPrompt
} from "./studioDialog";

const VIEW_TITLE_ZH: Record<StudioViewTab, string> = {
  build: "配队配装",
  timeline: "合轴排轴",
  diag: "伤害分析",
  eval: "养成收益",
  rank: "强度排行",
  planner: "多队排班",
  env: "敌人环境",
  wiki: "机制百科",
  enka: "UID 展柜",
  all: "全部展开"
};

function updateDocumentTitleForView(): void {
  const view = appStore.state.studioView || "build";
  const lang = appStore.state.lang || "zh";
  localizeDocumentTitle(VIEW_TITLE_ZH[view], lang);
}

function applyThemeToDOM() {
  const html = document.documentElement;
  if (appStore.state.theme === "light") {
    html.classList.add("light");
    html.classList.remove("dark");
  } else {
    html.classList.add("dark");
    html.classList.remove("light");
  }
  const btn = document.getElementById("themeToggleBtn");
  if (btn) {
    const raw = appStore.state.theme === "light" ? "切换暗色主题" : "切换亮色主题";
    const lang = appStore.state.lang || "zh";
    btn.textContent = lang === "zh" ? raw : translateText(raw, lang);
  }
}

function applyLangBarState() {
  const cur = appStore.state.lang || "zh";
  document.querySelectorAll<HTMLButtonElement>("#langSwitchBar .lang-btn, .dropdown-lang-row .lang-btn").forEach((btn) => {
    const isAct = btn.dataset.lang === cur;
    btn.classList.toggle("active", isAct);
    btn.setAttribute("aria-pressed", isAct ? "true" : "false");
  });
}

function bindCardKeyboardActivation(el: HTMLElement, onActivate: () => void): void {
  el.addEventListener("keydown", (ev: KeyboardEvent) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      onActivate();
    }
  });
}

function performGlobalUndo(): void {
  const undone = undoLastAction();
  if (!undone) {
    showStudioToast("当前没有可撤销的操作", { tone: "info" });
    return;
  }
  refreshAllUI();
  showStudioToast(`✓ 已撤销：${undone.label}`, { tone: "ok" });
  announceStatus(`✓ 已撤销：${undone.label}`);
}

function showUndoableToast(msg: string, tone: "info" | "ok" | "warn" = "ok"): void {
  showStudioToast(msg, {
    tone,
    onUndo: () => performGlobalUndo()
  });
}

let pendingRafRefresh = 0;
function scheduleRefreshUI(): void {
  if (typeof requestAnimationFrame !== "function") {
    refreshAllUI();
    return;
  }
  if (pendingRafRefresh) return;
  pendingRafRefresh = requestAnimationFrame(() => {
    pendingRafRefresh = 0;
    refreshAllUI();
  });
}

// ============================================================================
// Simulation & View Memoization Caches (Zero-Jank Architecture)
// ============================================================================
let currentSimSignature = "";
let currentSimCoreSignature = "";
let lastSimCoreSignature = "";
const SIM_RESULT_CACHE_LIMIT = 32;
const simResultCache = new Map<string, any>();

/** Tracks last rendered signature per section so untouched hidden views skip teardown/rebuild. */
const sectionRenderedSig: Record<string, string> = {};
let railRenderDirty = true;
let allViewHydrationSeq = 0;

const subGainMemo = new Map<string, any[]>();
let swapPresetMemoKey = "";
let swapPresetMemoVal: any[] = [];
let swapPresetLoadingKey = "";
let swapPresetReqSeq = 0;

const EVAL_TAB_CACHE_LIMIT = 32;
const evalTabMemo = new Map<string, any>();
let evalTabLoadingKey = "";
let evalTabReqSeq = 0;

const BOSS_CARD_CACHE_LIMIT = 128;
interface CachedBossSim {
  chosenStageId: string;
  teamActualDps: number;
  da3MinTotal: number;
  teamDpr: number;
  cycleSec: number;
  squadMeta: EndgameSquadMeta;
}
const bossCardSimMemo = new Map<string, CachedBossSim>();
let bossHydrationSeq = 0;

let dilutionMemoKey = "";
let dilutionMemoVal: TeamDilutionAnalysis | null = null;
let dilutionLoading = false;
let dilutionReqSeq = 0;
let goldMatrixMemoKey = "";
let goldMatrixMemoVal: GoldMatrixResult | null = null;
let goldMatrixLoading = false;
let goldMatrixReqSeq = 0;
let ceilingMemoKey = "";
let ceilingMemoVal: CeilingAndSensitivityResult | null = null;

function getMemoizedCeilingAnalysis(sim: any): CeilingAndSensitivityResult {
  if (ceilingMemoKey === currentSimSignature && ceilingMemoVal) {
    return ceilingMemoVal;
  }
  ceilingMemoVal = evaluateTheoreticalCeilingAndSensitivity(
    sim,
    appStore.state.env,
    getSquadEndgameMeta(sim)
  );
  ceilingMemoKey = currentSimSignature;
  return ceilingMemoVal;
}

function resolveEffectiveSlotFourPc(sl: SlotConfig | null): string {
  if (!sl || !sl.cid || !CHAR_MAP[sl.cid]) return "无";
  if (sl.buildMode === "pieces") {
    const counts: Record<string, number> = {};
    for (const p of sl.pieces || []) {
      if (p?.set) counts[p.set] = (counts[p.set] || 0) + 1;
    }
    const found = Object.entries(counts).find(([, c]) => c >= 4);
    return found ? found[0] : "无";
  }
  return !sl.fourPc || sl.fourPc === "默认" ? CHAR_MAP[sl.cid].def4pc || "无" : sl.fourPc;
}

/**
 * Deterministic signature of ALL inputs that affect `generateSmartTimeline(active, swapCfg, env)`.
 * Whenever `!appStore.state.timelineDirty` and this signature changes (e.g. Rina M0→M1, carry Hormone Punk 4pc,
 * swapConfig tweak, or loading a snapshot with stale auto-generated blocks), the timeline regenerates cleanly.
 */
function computeAutoTimelineSignature(slots: Array<SlotConfig | null>, env: any): string {
  const activeParts: string[] = [];
  let carryHormone = 0;
  for (let i = 0; i < (slots || []).length; i++) {
    const sl = slots[i];
    if (!sl || !sl.cid || !CHAR_MAP[sl.cid]) continue;
    const ch = CHAR_MAP[sl.cid];
    const m = sl.m ?? (ch.r === "A" ? 6 : 0);
    if (activeParts.length === 0) {
      carryHormone = resolveEffectiveSlotFourPc(sl) === "激素" ? 1 : 0;
    }
    activeParts.push(`${i}:${sl.cid}:${m}`);
  }
  const sc = env?.swapConfig || makeDefaultSwapConfig(env?.swapMode || "standard");
  return `${getRegistryVersion()}|${activeParts.join(",")}|H:${carryHormone}|SC:${sc.commitOverlap ?? ""}:${sc.safetyPolicy ?? ""}:${sc.protectChanneled !== false ? 1 : 0}:${sc.buffWeave ?? ""}:${sc.chainTech ?? ""}:${sc.parryCount ?? ""}`;
}

function computeSimSignature(excludeDaOps = false): string {
  const st = appStore.state;
  const envCopy = { ...st.env };
  delete envCopy.timelineAnalysis;
  delete envCopy.timelineBlocks;
  delete envCopy.timelineAutoSig;
  delete envCopy.timelineAutoManaged;
  if (excludeDaOps) {
    delete envCopy.daOpsScore;
  }
  return JSON.stringify({
    rv: getRegistryVersion(),
    s: st.slots,
    e: envCopy,
    tb: st.env?.timelineCoupled ? st.timelineBlocks : null
  });
}

function computeSwapBaseSignature(): string {
  const st = appStore.state;
  const envCopy = { ...st.env };
  delete envCopy.timelineAnalysis;
  delete envCopy.timelineBlocks;
  delete envCopy.timelineAutoSig;
  delete envCopy.timelineAutoManaged;
  delete envCopy.daOpsScore;
  delete envCopy.swapConfig;
  delete envCopy.swapMode;
  delete envCopy.timelineCoupled;
  return JSON.stringify({
    rv: getRegistryVersion(),
    s: st.slots,
    e: envCopy
  });
}

function computeBossCardsSquadSig(): string {
  const st = appStore.state;
  const env = st.env || {};
  return JSON.stringify({
    rv: getRegistryVersion(),
    s: st.slots,
    bb: env.bangbooId,
    bbs: env.bangbooStar,
    ibd: env.includeBangbooDmg,
    sw: env.swapConfig,
    mm: env.metricMode,
    rb: env.rollBudget,
    spm: env.stunPhysicsMode,
    pot: env.potAwakening,
    er2: env.er2pcCountsInit
  });
}

function computePickerSignature(): string {
  const st = appStore.state;
  return JSON.stringify({
    rv: getRegistryVersion(),
    cids: st.slots.map((s) => s?.cid || null),
    tab: st.pickerTab,
    cat: st.presetCat,
    col: Boolean(st.pickerCollapsed),
    own: (st.ownedChars || []).length,
    vault: Object.keys(enkaVault.agents || {}).length,
    lang: st.lang || "zh",
    stage: st.env?.stageId || "none",
    eg: st.env?.activeEndgameId || "",
    def: st.env?.enemyDef || 953
  });
}

function refreshThemeOnly(): void {
  applyThemeToDOM();
  scheduleSaveWorkspace(150);
}

function refreshLangOnly(): void {
  const curLang: LangCode = appStore.state.lang || "zh";
  applyLangBarState();
  applyThemeToDOM();
  updateDocumentTitleForView();
  if (curLang !== "zh" || lastLocalizedDocLang !== "zh") {
    localizeDOM(document.body, curLang);
    lastLocalizedDocLang = curLang;
  }
  // Re-render inline SVGs that bake translated labels directly into SVG <text> nodes
  const curView = appStore.state.studioView || "build";
  if ((curView === "timeline" || curView === "all") && appStore.lastSimResult) {
    const svgWrap = document.getElementById("timelineSvgWrap");
    if (svgWrap) {
      const active = getActiveMembersForUI();
      const tl =
        appStore.lastSimResult.timelineAnalysis ||
        appStore.state.env.timelineAnalysis ||
        analyzeTimeline(appStore.state.timelineBlocks, active);
      const prevLeft = svgWrap.scrollLeft;
      svgWrap.innerHTML = renderTimelineSVG(
        appStore.state.timelineBlocks,
        active,
        tl,
        appStore.state.selectedBlockId || appStore.state.timelineBlocks[0]?.id
      );
      svgWrap.scrollLeft = prevLeft;
    }
  }
  if ((curView === "diag" || curView === "all") && appStore.lastSimResult) {
    sectionRenderedSig.sec02 = "";
    renderSection02KPIsAndDiag(appStore.lastSimResult);
  }
  // Mark non-visible cached section signatures stale for language so they localize cleanly when visited
  syncOutputRailUI(true);
  syncGlobalOptControls();
  scheduleSaveWorkspace(150);
}

function refreshPickerVisibilityOnly(): void {
  applyStudioVisibility();
  const lang = appStore.state.lang || "zh";
  const collapseBtn = document.getElementById("togglePickerCollapseBtn");
  if (collapseBtn && lang !== "zh") {
    localizeDOM(collapseBtn, lang);
  }
  if (!appStore.state.pickerCollapsed) {
    const pSig = computePickerSignature();
    if (sectionRenderedSig.sec01Body !== pSig) {
      renderSection01Picker();
      sectionRenderedSig.sec01Body = pSig;
      const body = document.getElementById("sec01Body");
      if (body && lang !== "zh") localizeDOM(body, lang);
    }
  }
  scheduleSaveWorkspace(150);
}

function syncStudioNavActiveOnly(): void {
  const nav = document.getElementById("studioNavBar");
  if (!nav) return;
  const cur = appStore.state.studioView || "build";
  nav.querySelectorAll<HTMLButtonElement>("[data-studio-tab]").forEach((btn) => {
    const isAct = btn.dataset.studioTab === cur;
    btn.classList.toggle("active", isAct);
    btn.setAttribute("aria-selected", isAct ? "true" : "false");
  });
}

function switchStudioView(next: StudioViewTab, pushHistory = true): void {
  if (outputDrawerOpen) closeOutputDrawer();
  const prev = appStore.state.studioView || "build";
  appStore.state.studioView = next;
  if (next === "enka") {
    appStore.state.enkaPanelOpen = true;
  }
  if (pushHistory && typeof history !== "undefined" && history.pushState) {
    const targetHash = `#/${next}`;
    if (location.hash !== targetHash) {
      history.pushState(null, "", targetHash);
    }
  }
  if (prev === next && appStore.lastSimResult) {
    return;
  }
  // Fast view switch when simulation result is already fresh (0ms simulation, zero teardown of untouched sections!)
  if (appStore.lastSimResult && lastSimCoreSignature) {
    bossHydrationSeq++;
    allViewHydrationSeq++;
    lastRenderedStudioView = next;
    applyStudioVisibility();
    syncStudioNavActiveOnly();
    updateDocumentTitleForView();
    renderOnboardingBanner();
    renderEnkaPanel();
    renderVisibleSectionsForView(next, appStore.lastSimResult, true);
    scheduleSaveWorkspace(250);
    return;
  }
  refreshAllUI();
}

let finderSeq = 0;
let finderLoading = false;
let finderElapsedMs = 0;
let finderCacheKey = "";
let finderCachedTeams: any[] = [];
/** Ephemeral open state for the finder anchor picker popover (not persisted). */
let finderPickOpen = false;
/** One-time document listeners that close the anchor picker on outside click or Escape. */
let finderAnchorOutsideBound = false;
/** True while a browser IME composition is active anywhere on the page. */
let imeComposing = false;
let imeGuardBound = false;
let imeDeferredPickerRerender: (() => void) | null = null;
let physicsDrawerOpen = false;
const EVAL_WEP_TOP_N = 8;
let evalWepShowAll = false;
let evalWepFourStarOnly = false;
let dilutionTargetSlotIdx = 0;
let dilutionEnvTab: "stage" | "boss" = "stage";
let diagInspectorSlotIdx = 0;
let diagLedgerOpen = true;
let endgameFilterTab: "ongoing" | "da" | "shiyu" | "other" = "ongoing";
let lastRenderedStudioView: StudioViewTab | null = null;
let lastLocalizedDocLang: LangCode = "zh";
let outputDrawerOpen = false;
let drawerPrevFocus: HTMLElement | null = null;
let drawerDetachTrap: (() => void) | null = null;
let autoDiscRunning = false;
let autoDiscReqSeq = 0;
let lastAutoDiscUndoSlots: Array<SlotConfig | null> | null = null;
const slotWepOptBusy = new Set<number>();

function getOptIncludeWeapon(): boolean {
  return appStore.state.optIncludeWeapon !== false;
}

function getOptFourStarOnly(): boolean {
  return Boolean(appStore.state.optWeaponFourStarOnly);
}

function getGlobalAutoOptLabelZh(busy: boolean): string {
  if (busy) return "全局寻优中...";
  return getOptIncludeWeapon() ? "一键寻优" : "一键优盘";
}

function getGlobalAutoOptTipZh(): string {
  if (!getOptIncludeWeapon()) {
    return "全队3人联合全局寻优：保持当前音擎不变，仅匹配最高伤 4件套 + 2件套 + [4][5][6]主词条 + 精确副词条（光环不撞车）";
  }
  return getOptFourStarOnly()
    ? "全队3人联合全局寻优：仅在四星(A级)满精音擎中匹配最高伤音擎 + 4件套 + 2件套 + [4][5][6]主词条 + 精确副词条（光环不撞车）"
    : "全队3人联合全局寻优：在全部音擎(S级R1 / A级R5)中匹配最高伤音擎 + 4件套 + 2件套 + [4][5][6]主词条 + 精确副词条（光环不撞车）";
}

function getSlotWepOptLabelZh(busy: boolean, onlyFourStar: boolean): string {
  if (busy) return "寻优中...";
  return onlyFourStar ? "✦ 四星寻优" : "✦ 自动寻优";
}

function getSlotWepOptTipZh(onlyFourStar: boolean): string {
  return onlyFourStar
    ? "仅在四星(A级)满精音擎中为本角色自动挑选最高伤音擎"
    : "在全部同职业音擎(S级R1 / A级R5)中为本角色自动挑选最高伤音擎";
}

function syncGlobalOptControls(): void {
  const includeWep = getOptIncludeWeapon();
  const fourStar = getOptFourStarOnly();
  const lang: LangCode = appStore.state.lang || "zh";
  const t = (zh: string) => (lang === "zh" ? zh : translateText(zh, lang));

  const syncChk = (id: string, checked: boolean, disabled = false) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.checked = checked;
    el.disabled = disabled;
    const lbl = el.closest("label");
    if (lbl) {
      lbl.classList.toggle("is-checked", checked);
      lbl.classList.toggle("is-disabled", disabled);
    }
  };

  syncChk("compactOptWepChk", includeWep, autoDiscRunning);
  syncChk("railOptWepChk", includeWep, autoDiscRunning);
  syncChk("compactOptFourStarChk", fourStar, autoDiscRunning || !includeWep);
  syncChk("railOptFourStarChk", fourStar, autoDiscRunning || !includeWep);

  const label = t(getGlobalAutoOptLabelZh(autoDiscRunning));
  const tip = t(getGlobalAutoOptTipZh());

  const railBtn = document.getElementById("autoDiscBtn") as HTMLButtonElement | null;
  if (railBtn) {
    railBtn.disabled = autoDiscRunning;
    railBtn.textContent = label;
    railBtn.title = tip;
  }
  const compactBtn = document.getElementById("compactAutoDiscBtn") as HTMLButtonElement | null;
  if (compactBtn) {
    compactBtn.disabled = autoDiscRunning;
    compactBtn.title = tip;
    const txt = compactBtn.querySelector<HTMLElement>(".compact-auto-txt");
    if (txt) {
      txt.textContent = label;
    }
  }

  document.querySelectorAll<HTMLInputElement>("[data-slot-wep-4star]").forEach((chk) => {
    const idx = Number(chk.dataset.slotWep4star);
    const busy = slotWepOptBusy.has(idx);
    chk.checked = fourStar;
    chk.disabled = busy;
    const lbl = chk.closest("label");
    if (lbl) {
      lbl.classList.toggle("is-checked", fourStar);
      lbl.classList.toggle("is-disabled", busy);
    }
  });

  document.querySelectorAll<HTMLButtonElement>("[data-slot-opt-wep]").forEach((btn) => {
    const idx = Number(btn.dataset.slotOptWep);
    const busy = slotWepOptBusy.has(idx);
    btn.disabled = busy;
    btn.textContent = t(getSlotWepOptLabelZh(busy, fourStar));
    btn.title = t(getSlotWepOptTipZh(fourStar));
  });
}

function setAutoDiscButtonsBusy(_busy: boolean): void {
  syncGlobalOptControls();
}

function closeDiscOptResultBanner(): void {
  const el = document.getElementById("discOptResultBanner");
  if (el) el.remove();
}

function fmtOptSetPair(fourPc: string, twoPc: string): string {
  if (!fourPc || fourPc === "无") {
    return twoPc && twoPc !== "无" ? `散搭2+2+${twoPc}2` : "2+2+2散搭";
  }
  return twoPc && twoPc !== "无" ? `${fourPc}4 + ${twoPc}2` : `${fourPc}4`;
}

function renderDiscOptResultBanner(result: GlobalDiscOptResult, elapsedMs: number): void {
  closeDiscOptResultBanner();
  const isDpr = result.metricMode === "dpr";
  const fmtMetric = (v: number) => (isDpr ? fmtWan(v) : fmtNum(v));
  const metricLabel = isDpr ? "DPR" : "DPS";
  const gainPctNum = result.gainPct * 100;
  const gainStr = result.alreadyOptimal
    ? "已是最高伤"
    : `${metricLabel} ${gainPctNum >= 0 ? "+" : ""}${gainPctNum.toFixed(2)}%`;
  const gainToneCls = result.alreadyOptimal ? "is-flat" : gainPctNum < -0.005 ? "is-down" : "";

  const banner = document.createElement("aside");
  banner.id = "discOptResultBanner";
  banner.className = "disc-opt-banner";
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");

  const rowsHtml = result.slotDiffs
    .map((d) => {
      const beforeSet = fmtOptSetPair(d.beforeFourPc, d.beforeTwoPc);
      const afterSet = fmtOptSetPair(d.afterFourPc, d.afterTwoPc);
      const setChanged = d.beforeFourPc !== d.afterFourPc || d.beforeTwoPc !== d.afterTwoPc;
      const mainChanged = d.beforeDisc !== d.afterDisc;
      const modeSwitched = d.beforeBuildMode === "pieces" && d.afterBuildMode === "auto";
      const beforeWepLbl = `[${d.beforeWepRank}·R${d.beforeRef}] ${d.beforeWepName}`;
      const afterWepLbl = `[${d.afterWepRank}·R${d.afterRef}] ${d.afterWepName}`;
      return `
        <div class="disc-opt-row ${d.changed ? "is-changed" : ""}">
          ${renderAgentAvatar(d.cid, d.name, d.eb, "av-xs")}
          <div class="disc-opt-row-body">
            <div class="disc-opt-row-head">
              <span>${d.slotIdx + 1}号 · ${escHtml(d.name)}</span>
              <span class="disc-opt-tag ${d.changed ? "" : "is-same"}">${
                modeSwitched ? "逐盘→最优" : d.changed ? "已优化" : "保持不变"
              }</span>
            </div>
            ${
              result.includeWeapons
                ? `<div class="disc-opt-diff-line diff-wep">
                    ${
                      d.wepChanged
                        ? `音擎: <span class="diff-old">${escHtml(beforeWepLbl)}</span> → <span class="diff-new">${escHtml(afterWepLbl)}</span>`
                        : `音擎: <span>${escHtml(afterWepLbl)}</span>`
                    }
                  </div>`
                : ""
            }
            <div class="disc-opt-diff-line">
              ${
                setChanged
                  ? `<span class="diff-old">${escHtml(beforeSet)}</span> → <span class="diff-new">${escHtml(afterSet)}</span>`
                  : `<span>${escHtml(afterSet)}</span>`
              }
            </div>
            ${
              d.afterDisc
                ? `<div class="disc-opt-diff-line diff-main">${
                    mainChanged
                      ? `主词条: <span class="diff-old">${escHtml(fmtDiscZh(d.beforeDisc))}</span> → <span class="diff-new">${escHtml(fmtDiscZh(d.afterDisc))}</span>`
                      : `主词条: ${escHtml(fmtDiscZh(d.afterDisc))}`
                  }</div>`
                : ""
            }
          </div>
        </div>
      `;
    })
    .join("");

  const titleZh = result.alreadyOptimal
    ? result.onlyFourStarWeapons
      ? "当前已是四星全局最优"
      : "当前已是全局最优"
    : result.includeWeapons
      ? result.onlyFourStarWeapons
        ? "一键全局寻优完成 · 仅四星"
        : "一键全局寻优完成"
      : "一键全局优盘完成";

  const scopeMetaZh = result.includeWeapons
    ? result.onlyFourStarWeapons
      ? "四星(A级)音擎+4件套+2件套+主词条+1词精算"
      : "全音擎(S+A)+4件套+2件套+主词条+1词精算"
    : "4件套+2件套+主词条+1词精算";

  banner.innerHTML = `
    <div class="disc-opt-head">
      <div class="disc-opt-head-left">
        <span class="disc-opt-title">${titleZh}</span>
        <span class="disc-opt-gain mono ${gainToneCls}">${escHtml(gainStr)}</span>
      </div>
      <button type="button" class="disc-opt-close" id="discOptCloseBtn" aria-label="关闭优盘结果">×</button>
    </div>
    <div class="disc-opt-kpi">
      <div class="disc-opt-kpi-row mono">
        ${
          result.alreadyOptimal
            ? `<span class="disc-opt-after">${escHtml(fmtMetric(result.afterMetric))}</span><span class="muted" style="font-size:11.5px;">(${metricLabel})</span>`
            : `<span class="disc-opt-before">${escHtml(fmtMetric(result.beforeMetric))}</span>
               <span class="disc-opt-arrow">→</span>
               <span class="disc-opt-after">${escHtml(fmtMetric(result.afterMetric))}</span>
               <span class="muted" style="font-size:11.5px;">(${metricLabel})</span>`
        }
      </div>
      <div class="disc-opt-meta mono">已联合检索 ${result.evaluatedCount} 套组合 · ${scopeMetaZh} · ${Math.round(elapsedMs)} ms</div>
      ${
        result.switchedForConstraint
          ? `<div class="disc-opt-note">已按「仅四星(A级)音擎」限制切换为四星最高伤方案，点下方「撤销还原」可恢复原配装</div>`
          : ""
      }
      ${
        result.switchedFromPieces
          ? `<div class="disc-opt-note">已从「逐盘精调」切换为「自动最优」测算理论最高伤，点下方「撤销还原」可恢复真盘</div>`
          : ""
      }
    </div>
    <div class="disc-opt-list">${rowsHtml}</div>
    <div class="disc-opt-foot">
      ${
        !result.alreadyOptimal && lastAutoDiscUndoSlots
          ? `<button type="button" class="btn btn-sm" id="discOptUndoBtn">撤销还原</button>`
          : `<span class="muted" style="font-size:11px;">团队光环无撞车</span>`
      }
      <div class="disc-opt-foot-right">
        <button type="button" class="btn btn-sm btn-primary" id="discOptDismissBtn">确认收起</button>
      </div>
    </div>
  `;

  document.body.appendChild(banner);
  if (appStore.state.lang !== "zh") {
    localizeDOM(banner, appStore.state.lang);
  }

  banner.querySelector("#discOptCloseBtn")?.addEventListener("click", closeDiscOptResultBanner);
  banner.querySelector("#discOptDismissBtn")?.addEventListener("click", closeDiscOptResultBanner);
  banner.querySelector("#discOptUndoBtn")?.addEventListener("click", () => {
    if (!lastAutoDiscUndoSlots) return;
    lastAutoDiscUndoSlots = null;
    closeDiscOptResultBanner();
    performGlobalUndo();
  });
}

async function handleGlobalAutoDiscOptimize(): Promise<void> {
  if (autoDiscRunning) return;
  const hasAnyAgent = appStore.state.slots.some((s) => s && s.cid && CHAR_MAP[s.cid]);
  if (!hasAnyAgent) {
    showStudioToast("请先至少上阵 1 名代理人再执行一键寻优", { tone: "warn" });
    return;
  }

  const includeWeapons = getOptIncludeWeapon();
  const onlyFourStarWeapons = includeWeapons && getOptFourStarOnly();
  const optOptions = { includeWeapons, onlyFourStarWeapons };

  autoDiscRunning = true;
  const myReqSeq = ++autoDiscReqSeq;
  const startSquadKey = appStore.state.slots.map((s) => s?.cid || "").join(",");
  setAutoDiscButtonsBusy(true);
  const snapshotBefore = deepClone(appStore.state.slots);
  const optEnv = {
    ...appStore.state.env,
    timelineAutoManaged: !appStore.state.timelineDirty
  };
  const t0 = performance.now();

  try {
    let result: GlobalDiscOptResult;
    let elapsedMs: number;
    let usedFallback = false;
    try {
      const resp = await runWorkerOptimizeTeamDiscsGlobal(snapshotBefore, optEnv, optOptions);
      result = resp.result;
      elapsedMs = resp.elapsedMs;
    } catch (workerErr: any) {
      if (workerErr instanceof WorkerCancelledError) return;
      usedFallback = true;
      showStudioToast(`后台线程不可用 (${workerErr?.message || "已切换主线程计算"})，请稍候...`, { tone: "warn", durationMs: 2500 });
      result = optimizeTeamDiscsGlobal(snapshotBefore, optEnv, CHAR_MAP, SC_WEPS, DISC_SETS, optOptions);
      elapsedMs = performance.now() - t0;
    }

    // Discard stale reply if user switched squad while worker was running
    const curSquadKey = appStore.state.slots.map((s) => s?.cid || "").join(",");
    if (myReqSeq !== autoDiscReqSeq || curSquadKey !== startSquadKey) {
      return;
    }

    if (!result.alreadyOptimal) {
      const undoTag = includeWeapons
        ? onlyFourStarWeapons
          ? "一键寻优(仅四星)"
          : "一键寻优"
        : "一键优盘";
      pushUndoSnapshot(undoTag);
      lastAutoDiscUndoSlots = snapshotBefore;
      appStore.state.slots = result.optimizedSlots;
      refreshAllUI();
      announceStatus(`一键全局寻优完成，${result.metricMode === "dpr" ? "DPR" : "DPS"} 提升 ${(result.gainPct * 100).toFixed(2)}%`);
    } else {
      lastAutoDiscUndoSlots = null;
      announceStatus("当前已是全局最优");
    }
    renderDiscOptResultBanner(result, elapsedMs);
    if (usedFallback) {
      updatePerfBadge(`主线程寻优: ${Math.round(elapsedMs)} ms`);
    }
  } catch (err: any) {
    if (err instanceof WorkerCancelledError) return;
    showStudioToast(`一键寻优失败：${err?.message || "未知错误"}`, { tone: "error" });
  } finally {
    autoDiscRunning = false;
    setAutoDiscButtonsBusy(false);
  }
}

async function handleSlotWeaponOptimize(slotIdx: number): Promise<void> {
  if (slotWepOptBusy.has(slotIdx)) return;
  const sl = appStore.state.slots[slotIdx];
  const ch = sl?.cid ? CHAR_MAP[sl.cid] : null;
  if (!sl || !ch) return;

  const onlyFourStar = getOptFourStarOnly();
  const snapshotBefore = deepClone(appStore.state.slots);
  const optEnv = {
    ...appStore.state.env,
    timelineAutoManaged: !appStore.state.timelineDirty
  };

  slotWepOptBusy.add(slotIdx);
  syncGlobalOptControls();

  try {
    let result: SlotWeaponOptResult;
    try {
      const resp = await runWorkerOptimizeSlotWeapon(snapshotBefore, slotIdx, optEnv, { onlyFourStar });
      result = resp.result;
    } catch (workerErr: any) {
      if (workerErr instanceof WorkerCancelledError) return;
      result = optimizeWeaponForSlot(snapshotBefore, slotIdx, optEnv, CHAR_MAP, SC_WEPS, { onlyFourStar });
    }

    const curTarget = appStore.state.slots[slotIdx];
    if (!curTarget || curTarget.cid !== ch.id) return;

    if (result.noCandidates) {
      showStudioToast(`【${ch.n}】当前职业暂无可选${onlyFourStar ? "四星(A级)" : ""}音擎`, { tone: "warn" });
      return;
    }

    if (result.alreadyOptimal) {
      showStudioToast(
        `【${ch.n}】当前已是${onlyFourStar ? "四星(A级)" : "全部"}音擎最优解（[${result.afterWepRank}·R${result.afterRef}] ${result.afterWepName}）`,
        { tone: "ok" }
      );
      return;
    }

    pushUndoSnapshot(`${slotIdx + 1}号位${onlyFourStar ? "四星" : ""}音擎寻优`);
    curTarget.wid = result.afterWid;
    curTarget.ref = result.afterRef;
    refreshAllUI();

    const metricLbl = result.metricMode === "dpr" ? "DPR" : "DPS";
    const pctNum = result.gainPct * 100;
    const pctStr = `${pctNum >= 0 ? "+" : ""}${pctNum.toFixed(2)}%`;
    const scopeTag = onlyFourStar ? "仅四星 · " : "";
    showUndoableToast(
      `✓ ${slotIdx + 1}号位【${ch.n}】音擎寻优：[${result.beforeWepRank}·R${result.beforeRef}] ${result.beforeWepName} → [${result.afterWepRank}·R${result.afterRef}] ${result.afterWepName}（${scopeTag}${metricLbl} ${pctStr}）`,
      "ok"
    );
  } catch (err: any) {
    if (err instanceof WorkerCancelledError) return;
    showStudioToast(`音擎寻优失败：${err?.message || "未知错误"}`, { tone: "error" });
  } finally {
    slotWepOptBusy.delete(slotIdx);
    syncGlobalOptControls();
  }
}

function isDesktopWideForPin(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(min-width: 1280px)").matches
    : false;
}

function isOutputRailVisible(): boolean {
  const activePinned = Boolean(appStore.state.outputRailPinned) && isDesktopWideForPin();
  return activePinned || outputDrawerOpen;
}

function flushOutputRailIfDirty(): void {
  if (!railRenderDirty || !appStore.lastSimResult || !isOutputRailVisible()) return;
  railRenderDirty = false;
  renderLiveTelemetryBar(appStore.lastSimResult);
  renderSnapshotBar(appStore.lastSimResult);
}

function syncOutputRailUI(localizePin = true): void {
  const frame = document.getElementById("appFrame");
  const rail = document.getElementById("outputRail") as (HTMLElement & { inert?: boolean }) | null;
  const backdrop = document.getElementById("railBackdrop");
  const pinBtn = document.getElementById("railPinBtn");
  const pinText = document.getElementById("railPinBtnText");
  const expandBtn = document.getElementById("compactExpandBtn");
  const mobilePill = document.getElementById("mobileDpsPill");

  const wide = isDesktopWideForPin();
  const pinned = Boolean(appStore.state.outputRailPinned);
  const activePinned = pinned && wide;
  const activeDrawer = outputDrawerOpen && !activePinned;
  const isRailVisible = activePinned || activeDrawer;

  if (isRailVisible && railRenderDirty && appStore.lastSimResult) {
    flushOutputRailIfDirty();
  }

  if (frame) {
    frame.classList.toggle("rail-pinned", pinned);
    frame.classList.toggle("rail-open", activeDrawer);
  }
  if (rail) {
    rail.setAttribute("aria-hidden", isRailVisible ? "false" : "true");
    if ("inert" in rail) {
      rail.inert = !isRailVisible;
    }
  }
  if (backdrop) {
    backdrop.setAttribute("aria-hidden", activeDrawer ? "false" : "true");
  }
  if (expandBtn) {
    expandBtn.setAttribute("aria-expanded", activeDrawer ? "true" : "false");
  }
  if (mobilePill) {
    mobilePill.setAttribute("aria-expanded", activeDrawer ? "true" : "false");
  }
  if (pinBtn && pinText) {
    const lang = appStore.state.lang || "zh";
    pinBtn.classList.toggle("active", activePinned);
    pinBtn.setAttribute("aria-pressed", activePinned ? "true" : "false");
    const pinLbl = activePinned ? "取消固定" : "固定";
    const pinTip = activePinned ? "取消右侧固定，收起为顶部精简栏" : "固定到右侧常驻显示";
    pinText.textContent = lang === "zh" ? pinLbl : translateText(pinLbl, lang);
    pinBtn.setAttribute("title", lang === "zh" ? pinTip : translateText(pinTip, lang));
    if (localizePin && lang !== "zh") {
      localizeDOM(pinBtn, lang);
    }
  }
}

function openOutputDrawer(): void {
  if (appStore.state.outputRailPinned && isDesktopWideForPin()) return;
  if (!outputDrawerOpen) {
    drawerPrevFocus = document.activeElement as HTMLElement | null;
  }
  outputDrawerOpen = true;
  syncOutputRailUI();
  const rail = document.getElementById("outputRail");
  if (rail) {
    if (drawerDetachTrap) drawerDetachTrap();
    drawerDetachTrap = attachFocusTrap(rail);
    focusFirstIn(rail, "#railCloseBtn");
  }
}

function closeOutputDrawer(): void {
  if (!outputDrawerOpen) return;
  outputDrawerOpen = false;
  if (drawerDetachTrap) {
    drawerDetachTrap();
    drawerDetachTrap = null;
  }
  syncOutputRailUI();
  restoreFocusSafe(drawerPrevFocus);
  drawerPrevFocus = null;
}

function toggleOutputPin(): void {
  if (!isDesktopWideForPin()) return;
  appStore.state.outputRailPinned = !appStore.state.outputRailPinned;
  outputDrawerOpen = false;
  if (drawerDetachTrap) {
    drawerDetachTrap();
    drawerDetachTrap = null;
  }
  syncOutputRailUI();
  scheduleSaveWorkspace(150);
}

function renderOnboardingBanner(): void {
  const host = document.getElementById("onboardingBanner");
  if (!host) return;
  const curView = appStore.state.studioView || "build";
  const show = !appStore.state.onboardingDismissed && (curView === "build" || curView === "all");
  host.hidden = !show;
  if (!show) {
    if (host.firstChild) host.replaceChildren();
    sectionRenderedSig.onboard = "hidden";
    return;
  }
  const lang = appStore.state.lang || "zh";
  const obSig = `shown:${lang}`;
  if (sectionRenderedSig.onboard === obSig && host.firstChild) return;
  sectionRenderedSig.onboard = obSig;

  host.innerHTML = `
    <div class="onboard-card" role="region" aria-label="新手 3 步快速上手指南">
      <div class="onboard-head">
        <div class="row" style="gap:8px;align-items:center;">
          <span class="badge b-info mono" data-no-i18n>QUICK START</span>
          <strong>3 步上手绝区零精算台</strong>
        </div>
        <div class="row" style="gap:6px;">
          <button type="button" class="btn btn-xs btn-ghost" id="onboardGlossaryBtn">新手术语速查表 →</button>
          <button type="button" class="btn btn-xs" id="onboardDismissBtn" aria-label="关闭引导">知道了，不再显示 ×</button>
        </div>
      </div>
      <div class="onboard-steps">
        <div class="onboard-step">
          <span class="onboard-num" data-no-i18n>01</span>
          <div>
            <strong>选队伍 / 同步展柜</strong>
            <p class="muted">点下方「热门速切编队」一键体验，或点左侧「UID 展柜」同步游戏内真实角色与驱动盘。</p>
          </div>
        </div>
        <div class="onboard-step">
          <span class="onboard-num" data-no-i18n>02</span>
          <div>
            <strong>调练度 &amp; 一键寻优</strong>
            <p class="muted">切换影画 M0~M6、音擎与套装；点击顶部黄色栏「一键寻优」自动匹配全队最高伤音擎与驱动盘（可勾选仅四星音擎）。</p>
          </div>
        </div>
        <div class="onboard-step">
          <span class="onboard-num" data-no-i18n>03</span>
          <div>
            <strong>看评分与伤害短板</strong>
            <p class="muted">顶部实时显示 DPS 与危局评分；切到「02 合轴」「03 伤害分析」「05 强度排行」「06 多队排班」「07 敌人环境」核对乘区、横评金数排名与多路首领。</p>
          </div>
        </div>
      </div>
    </div>
  `;

  if (lang !== "zh") localizeDOM(host, lang);

  host.querySelector("#onboardDismissBtn")?.addEventListener("click", () => {
    appStore.state.onboardingDismissed = true;
    scheduleSaveWorkspace(100);
    host.hidden = true;
    host.replaceChildren();
    sectionRenderedSig.onboard = "hidden";
  });
  host.querySelector("#onboardGlossaryBtn")?.addEventListener("click", () => {
    setWikiTab("glossary");
    switchStudioView("wiki");
  });
}

function renderActiveEnvQuickChip(): void {
  const host = document.getElementById("activeEnvQuickChip");
  if (!host) return;
  const env = appStore.state.env;
  const boss = resolveMatchedEndgamePreset(env);
  const stage = STAGE_BUFFS[env.stageId || "none"];
  const allNeutralRes = Object.values(env.elemResMap || {}).every((v) => Math.abs(Number(v) || 0) < 0.005);
  const isDefaultNeutral =
    !boss &&
    (env.stageId || "none") === "none" &&
    Math.abs((Number(env.enemyDef) || 953) - 953) < 0.5 &&
    allNeutralRes &&
    Math.abs((Number(env.miasmaFactor ?? 1)) - 1) < 0.005 &&
    !env.highAggro;
  const bossShort = boss
    ? boss.mode === "dummy"
      ? `标准木桩(${Math.round(env.enemyDef || 953)}防·无弱点)`
      : boss.name.split(/[（(]/)[0].trim()
    : isDefaultNeutral
    ? `标准木桩(${Math.round(env.enemyDef || 953)}防)`
    : `自定义环境(${Math.round(env.enemyDef || 953)}防)`;
  const stageShort = stage && stage.id !== "none" ? stage.name.split(/[（(]/)[0].trim() : "无场地Buff";
  const lang = appStore.state.lang || "zh";
  const chipSig = `${bossShort}|${stageShort}|${lang}`;
  if (sectionRenderedSig.envChip === chipSig && host.firstChild) return;
  sectionRenderedSig.envChip = chipSig;

  morphContainerHtml(
    host,
    `<button type="button" class="env-quick-chip" id="jumpToEnvChipBtn" title="当前伤害计算所用的敌人防御/抗性与场地天气，点击切换到「07 敌人与环境」修改">
      <span class="env-quick-k">当前敌人</span>
      <span class="env-quick-v">${escHtml(bossShort)} · ${escHtml(stageShort)}</span>
      <span class="env-quick-arrow" aria-hidden="true">▸</span>
    </button>`,
    { lang }
  );
  if (host.dataset.delegatedBound !== "1") {
    host.dataset.delegatedBound = "1";
    host.addEventListener("click", (ev) => {
      if ((ev.target as HTMLElement | null)?.closest("#jumpToEnvChipBtn")) {
        switchStudioView("env");
      }
    });
  }
}

function getSquadEndgameMeta(sim: any): EndgameSquadMeta {
  return buildEndgameSquadMeta(sim);
}

function loadPlannerSectionChunk(forceReset = false): void {
  const plannerBody = document.getElementById("secPlannerBody");
  if (plannerBody && (forceReset || !plannerBody.childElementCount || plannerBody.dataset.lazyState === "error")) {
    plannerBody.dataset.lazyState = "loading";
    plannerBody.innerHTML = `<div class="lb-loading-box"><div class="lb-spinner" aria-hidden="true"></div><div class="lb-loading-title">正在按需加载多队排班模块…</div></div>`;
    const curLangNow: LangCode = appStore.state.lang || "zh";
    if (curLangNow !== "zh") localizeDOM(plannerBody, curLangNow);
  }
  void import("./endgamePlannerPanel")
    .then(({ renderEndgamePlannerSection }) => {
      const body = document.getElementById("secPlannerBody");
      if (body) delete body.dataset.lazyState;
      const curV = appStore.state.studioView || "build";
      if (curV === "planner" || curV === "all") {
        renderEndgamePlannerSection({
          onJumpView: (nextView) => switchStudioView(nextView, true),
          onRefreshUI: () => refreshAllUI()
        });
      }
    })
    .catch((err: unknown) => {
      console.error("[Workbench] Failed to load endgamePlannerPanel:", err);
      const curV = appStore.state.studioView || "build";
      const body = document.getElementById("secPlannerBody");
      if (!body || (curV !== "planner" && curV !== "all")) return;
      body.dataset.lazyState = "error";
      const detail = err instanceof Error ? err.message : String(err || "Unknown error");
      body.innerHTML = `
        <div class="lb-empty-box" role="alert">
          <div class="lb-empty-title">多队排班模块加载失败</div>
          <div class="lb-loading-sub">可能因网络波动、静态资源被拦截或页面缓存过期所致（${escHtml(detail)}）</div>
          <div class="row" style="gap:8px;margin-top:6px;flex-wrap:wrap;justify-content:center;">
            <button type="button" class="btn btn-primary btn-sm" id="retryPlannerChunkBtn">重新加载模块</button>
            <button type="button" class="btn btn-sm" id="reloadPlannerPageBtn">刷新页面</button>
          </div>
        </div>
      `;
      body.querySelector("#retryPlannerChunkBtn")?.addEventListener("click", () => {
        loadPlannerSectionChunk(true);
      });
      body.querySelector("#reloadPlannerPageBtn")?.addEventListener("click", () => {
        window.location.reload();
      });
      const curLangNow: LangCode = appStore.state.lang || "zh";
      if (curLangNow !== "zh") localizeDOM(body, curLangNow);
    });
}

function renderSingleViewSection(section: "build_picker" | "slots" | "diag" | "timeline" | "eval" | "rank" | "planner" | "env" | "wiki", sim: any): void {
  const curLang: LangCode = appStore.state.lang || "zh";
  const viewKey = `${currentSimSignature}|${curLang}`;
  if (section === "build_picker") {
    renderActiveEnvQuickChip();
    const pSig = computePickerSignature();
    if (sectionRenderedSig.quickRibbon !== pSig) {
      renderQuickPresetRibbon();
      sectionRenderedSig.quickRibbon = pSig;
      const rib = document.getElementById("quickPresetRibbon");
      if (rib && curLang !== "zh") localizeDOM(rib, curLang);
    }
    if (!appStore.state.pickerCollapsed && sectionRenderedSig.sec01Body !== pSig) {
      renderSection01Picker();
      sectionRenderedSig.sec01Body = pSig;
      const body = document.getElementById("sec01Body");
      if (body && curLang !== "zh") localizeDOM(body, curLang);
    }
    return;
  }
  if (section === "slots") {
    const slotUiState = `${JSON.stringify(appStore.state.slotSheetOpen)}|${JSON.stringify(appStore.state.slotTuneOpen)}|${JSON.stringify(appStore.state.slotAdvOpen)}|${Object.keys(enkaVault.agents || {}).length}|${enkaVault.discPool.length}`;
    const sKey = `${viewKey}|${slotUiState}`;
    if (sectionRenderedSig.sec03 !== sKey) {
      renderSection03SlotCards(sim);
      sectionRenderedSig.sec03 = sKey;
    }
    return;
  }
  if (section === "diag") {
    if (sectionRenderedSig.sec02 !== viewKey) {
      renderSection02KPIsAndDiag(sim);
      sectionRenderedSig.sec02 = viewKey;
      if (curLang !== "zh") {
        const kpiEl = document.getElementById("sec02KPIs");
        const diagEl = document.getElementById("sec02Diag");
        if (kpiEl) localizeDOM(kpiEl, curLang);
        if (diagEl) localizeDOM(diagEl, curLang);
      }
    }
    return;
  }
  if (section === "timeline") {
    const tlKey = `${viewKey}|${appStore.state.timelineDirty ? 1 : 0}|${appStore.state.timelineStale ? 1 : 0}|${appStore.state.selectedBlockId || ""}|${appStore.state.timelineBlocks.length}`;
    if (sectionRenderedSig.sec04 !== tlKey) {
      renderSection04SwapAndTimeline(sim);
      sectionRenderedSig.sec04 = tlKey;
      const wrap = document.getElementById("sec04Body");
      if (wrap && curLang !== "zh") localizeDOM(wrap, curLang);
    }
    return;
  }
  if (section === "eval") {
    const evKey = `${viewKey}|${appStore.state.evalSlotIdx}|${appStore.state.evalTab}|${appStore.state.evalARef}|${appStore.state.evalIncludeRef ? 1 : 0}|${evalWepFourStarOnly ? 1 : 0}`;
    if (sectionRenderedSig.sec05 !== evKey) {
      renderSection05EvalCenter(sim);
      sectionRenderedSig.sec05 = evKey;
      const wrap = document.getElementById("sec05Body");
      if (wrap && curLang !== "zh") localizeDOM(wrap, curLang);
    }
    return;
  }
  if (section === "rank") {
    renderDpsLeaderboardSection(sim, {
      onApplySquad: (entry) => {
        applyLeaderboardEntryToWorkbench(entry);
        switchStudioView("build", true);
        showUndoableToast(`✓ 已套用「${entry.teamName}」(${entry.totalGold}金 · ${entry.profileTag})`, "ok");
      },
      onJumpView: (nextView) => switchStudioView(nextView, true),
      onRefreshUI: () => refreshAllUI()
    });
    return;
  }
  if (section === "planner") {
    loadPlannerSectionChunk(false);
    return;
  }
  if (section === "env") {
    const envKey = `${viewKey}|${endgameFilterTab}`;
    if (sectionRenderedSig.sec06 !== envKey) {
      renderSection06Environment();
      sectionRenderedSig.sec06 = envKey;
      const wrap = document.getElementById("sec06Body");
      if (wrap && curLang !== "zh") localizeDOM(wrap, curLang);
    }
    return;
  }
  if (section === "wiki") {
    const wikiKey = `${getRegistryVersion()}|${curLang}|${appStore.state.slots.map((s) => s?.cid || "").join(",")}`;
    if (sectionRenderedSig.sec07Wiki !== wikiKey) {
      renderMechanicsWikiSection();
      sectionRenderedSig.sec07Wiki = wikiKey;
    }
  }
}

function renderVisibleSectionsForView(curView: StudioViewTab, sim: any, progressiveAll = false): void {
  if (curView === "build") {
    renderSingleViewSection("build_picker", sim);
    renderSingleViewSection("slots", sim);
    return;
  }
  if (curView === "enka") {
    renderSingleViewSection("slots", sim);
    return;
  }
  if (curView === "diag") {
    renderSingleViewSection("diag", sim);
    return;
  }
  if (curView === "timeline") {
    renderSingleViewSection("timeline", sim);
    return;
  }
  if (curView === "eval") {
    renderSingleViewSection("eval", sim);
    return;
  }
  if (curView === "rank") {
    renderSingleViewSection("rank", sim);
    return;
  }
  if (curView === "planner") {
    renderSingleViewSection("planner", sim);
    return;
  }
  if (curView === "env") {
    renderSingleViewSection("env", sim);
    return;
  }
  if (curView === "wiki") {
    renderSingleViewSection("wiki", sim);
    return;
  }
  // curView === "all": paint above-the-fold sections immediately, then slice trailing sections via yieldToMain()
  renderSingleViewSection("build_picker", sim);
  renderSingleViewSection("slots", sim);
  const trailing: Array<"timeline" | "diag" | "eval" | "rank" | "planner" | "env" | "wiki"> = [
    "timeline",
    "diag",
    "eval",
    "rank",
    "planner",
    "env",
    "wiki"
  ];
  if (!progressiveAll) {
    for (const sec of trailing) renderSingleViewSection(sec, sim);
    return;
  }
  const mySeq = ++allViewHydrationSeq;
  void (async () => {
    for (const sec of trailing) {
      await yieldAfterPaint();
      if (mySeq !== allViewHydrationSeq || appStore.state.studioView !== "all") return;
      renderSingleViewSection(sec, appStore.lastSimResult || sim);
    }
  })();
}

export function refreshAllUI() {
  applyThemeToDOM();
  applyLangBarState();
  if (STAGE_BUFFS[appStore.state.env.stageId]) {
    appStore.state.env.stageBuffs = deepClone(STAGE_BUFFS[appStore.state.env.stageId]);
  }
  const matchedEndgame = resolveMatchedEndgamePreset(appStore.state.env);
  appStore.state.env.activeEndgameId = matchedEndgame?.id || "";
  appStore.state.env.bossRoomMods = matchedEndgame?.roomMods ? deepClone(matchedEndgame.roomMods) : null;
  const autoTlSig = computeAutoTimelineSignature(appStore.state.slots, appStore.state.env);
  const needAutoTlRegen =
    !appStore.state.timelineDirty &&
    appStore.state.env.timelineAutoSig !== autoTlSig;
  ensureTimelineInitialized(needAutoTlRegen);
  if (!appStore.state.timelineDirty) {
    appStore.state.env.timelineAutoSig = autoTlSig;
  }

  const nextCoreSig = computeSimSignature(true);
  const nextSig = computeSimSignature(false);
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  let simMs = 0;
  let simChanged = false;

  if (nextCoreSig === lastSimCoreSignature && appStore.lastSimResult) {
    simMs = 0;
  } else {
    const cachedSim = simResultCache.get(nextCoreSig);
    if (cachedSim) {
      appStore.lastSimResult = cachedSim;
      simMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    } else {
      const freshSim = simulateTeamV2(appStore.state.slots, appStore.state.env, CHAR_MAP, SC_WEPS);
      if (simResultCache.size >= SIM_RESULT_CACHE_LIMIT) {
        const oldestKey = simResultCache.keys().next().value;
        if (oldestKey !== undefined) simResultCache.delete(oldestKey);
      }
      simResultCache.set(nextCoreSig, freshSim);
      appStore.lastSimResult = freshSim;
      simMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    }
    lastSimCoreSignature = nextCoreSig;
    currentSimCoreSignature = nextCoreSig;
    simChanged = true;
  }

  if (nextSig !== currentSimSignature) {
    currentSimSignature = nextSig;
    if (subGainMemo.size > 24) subGainMemo.clear();
    closeDiscOptResultBanner();
  }
  scheduleSaveWorkspace(180);

  const curView: StudioViewTab = appStore.state.studioView || "build";
  const sameView = lastRenderedStudioView === curView;
  lastRenderedStudioView = curView;
  bossHydrationSeq++;
  allViewHydrationSeq++;

  const renderDom = () => {
    const r0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const curLang: LangCode = appStore.state.lang || "zh";
    applyStudioVisibility();
    updateDocumentTitleForView();
    renderTopBarState();
    renderCompactTelemetryBar(appStore.lastSimResult);

    if (isOutputRailVisible()) {
      railRenderDirty = false;
      renderLiveTelemetryBar(appStore.lastSimResult);
      renderSnapshotBar(appStore.lastSimResult);
    } else {
      railRenderDirty = true;
    }

    renderStudioNavBar(appStore.lastSimResult);
    renderOnboardingBanner();
    renderEnkaPanel();

    renderVisibleSectionsForView(curView, appStore.lastSimResult, !sameView && curView === "all");

    syncOutputRailUI(false);
    // Only walk full document.body on language change or initial non-zh boot; individual containers localize scoped subtrees
    if (curLang !== lastLocalizedDocLang) {
      localizeDOM(document.body, curLang);
      lastLocalizedDocLang = curLang;
    } else if (curLang !== "zh") {
      // Top bar & collapse button live in static index.html
      const topTools = document.querySelector(".side-tools");
      if (topTools) localizeDOM(topTools, curLang);
      const collapseBtn = document.getElementById("togglePickerCollapseBtn");
      if (collapseBtn) localizeDOM(collapseBtn, curLang);
    }
    syncGlobalOptControls();
    const renderMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - r0;
    const totalMs = simMs + renderMs;
    updatePerfBadge(`TS精算: ${totalMs.toFixed(1)} ms`);

    if (simChanged && appStore.lastSimResult?.activeCount > 0) {
      const isDps = appStore.state.env.metricMode !== "dpr";
      const valStr = isDps
        ? `真实DPS ${fmtNum(appStore.lastSimResult.teamActualDps)} / 秒`
        : `单轮DPR ${fmtWan(appStore.lastSimResult.teamDpr)}`;
      announceStatus(`队伍总输出已更新：${valStr}`);
    }
  };

  if (sameView) {
    runWithPreservedScroll(renderDom);
  } else {
    cancelPendingScrollGuard();
    renderDom();
  }
}

function applyStudioVisibility() {
  const view: StudioViewTab = appStore.state.studioView || "build";
  const showMap: Record<string, boolean> = {
    sec03: view === "build" || view === "enka" || view === "all",
    sec01: view === "build" || view === "all",
    sec04: view === "timeline" || view === "all",
    sec02: view === "diag" || view === "all",
    sec05: view === "eval" || view === "all",
    secRank: view === "rank" || view === "all",
    secPlanner: view === "planner" || view === "all",
    sec06: view === "env" || view === "all",
    sec07Wiki: view === "wiki" || view === "all"
  };
  Object.entries(showMap).forEach(([id, visible]) => {
    const el = document.getElementById(id);
    if (el && el.hidden !== !visible) el.hidden = !visible;
  });

  const sec01Body = document.getElementById("sec01Body");
  if (sec01Body) {
    sec01Body.hidden = !!appStore.state.pickerCollapsed;
  }
  const collapseBtn = document.getElementById("togglePickerCollapseBtn");
  if (collapseBtn) {
    const collapsed = Boolean(appStore.state.pickerCollapsed);
    collapseBtn.textContent = collapsed
      ? `展开全部配队与选人 (${PRESET_TEAMS.length}队 / ${SC_CHARS.length}人) ▼`
      : "收起选人台 ▲";
    collapseBtn.className = collapsed ? "btn btn-tonal" : "btn";
    collapseBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    collapseBtn.setAttribute("aria-controls", "sec01Body");
  }
}

function renderTopBarState() {
  const modTotal =
    Object.keys(customDB.chars).length +
    Object.keys(customDB.weps).length +
    Object.keys(customDB.discSets).length +
    Object.keys(customDB.bangboos).length;
  const wsBtn = document.getElementById("openWorkshopTopBtn");
  if (wsBtn) {
    wsBtn.textContent = modTotal > 0 ? `自定义工坊 (已改${modTotal}项)` : "自定义工坊";
  }
  const undoBtn = document.getElementById("undoActionBtn") as HTMLButtonElement | null;
  if (undoBtn) {
    const avail = canUndo();
    const lastLbl = getLastUndoLabel();
    undoBtn.disabled = !avail;
    undoBtn.textContent = avail && lastLbl ? `撤销：${lastLbl} (Ctrl+Z)` : "撤销上一步 (Ctrl+Z)";
  }
}

function renderCompactTelemetryBar(sim: any) {
  const bar = document.getElementById("outputCompactBar");
  const mobilePill = document.getElementById("mobileDpsPill");
  const isDps = appStore.state.env.metricMode !== "dpr";
  const aaAllOk = sim.activeCount > 0 && sim.aaLitCount === sim.activeCount;
  const goldBd = analyzeTeamGoldCost(appStore.state.slots, CHAR_MAP, SC_WEPS);
  const limGold = goldBd.totalGold;
  const goldTip = formatTeamGoldTooltip(goldBd);
  const active = getActiveMembersForUI();
  const activeBoss = resolveMatchedEndgamePreset(appStore.state.env);
  const eg = estimateEndgamePerformance(
    sim.teamActualDps || 0,
    sim.da3MinTotal || 0,
    appStore.state.env,
    getSquadEndgameMeta(sim)
  );
  const opsNote = eg.opsCappedReason ? `；${eg.opsCappedReason}` : "";
  const caNote = eg.counterAssistNote ? `；${eg.counterAssistNote}` : "";
  const mechNote = eg.mechanicDowntimeSummary ? `；${eg.mechanicDowntimeSummary}` : "";
  const compactEgTitle = activeBoss
    ? activeBoss.mode === "dummy"
      ? `已套用：${activeBoss.name}（全属性 0% 抗性、953 防、无场地 Buff；按危局 ${fmtWan(eg.daRefHp)} / 式舆 ${fmtWan(eg.shiyuRefHp)} 参考血线与 ${(eg.combatUptimeFactor * 100).toFixed(0)}% 有效输出率折算）`
      : activeBoss.mode === "shiyu"
      ? `已套用首领：${activeBoss.name}（${fmtWan(activeBoss.refHp)} 总血，预估 ${eg.shiyuTimedOut ? ">300s 超时" : `~${Math.round(eg.shiyuClearSec)}s`}，5万分制 S≥25,000，有效输出率 ${(eg.combatUptimeFactor * 100).toFixed(0)}%${mechNote}${caNote}）`
      : `已套用首领：${activeBoss.name}（${fmtWan(activeBoss.refHp)} 血线，打血 ${(eg.daKillPct * 100).toFixed(1)}%，有效输出率 ${(eg.combatUptimeFactor * 100).toFixed(0)}%${mechNote}${opsNote}${caNote}）`
    : `当前为自定义环境（按危局 ${fmtWan(eg.daRefHp)} / 式舆 ${fmtWan(eg.shiyuRefHp)} 参考血线与 ${(eg.combatUptimeFactor * 100).toFixed(0)}% 有效输出率折算；可在「07 敌人与环境」套用标准木桩或具体首领）`;

  const heroVal = isDps ? fmtNum(sim.teamActualDps) : fmtWan(sim.teamDpr);
  const heroUnit = isDps ? "/ 秒" : "/ 轮";
  const secLabel = isDps ? "DPR" : "DPS";
  const secVal = isDps ? fmtWan(sim.teamDpr) : `${fmtNum(sim.teamActualDps)}/s`;

  const snapLabels = ["A", "B", "C", "D"];
  const firstSnapIdx = (appStore.state.snapshots || []).findIndex(Boolean);
  let snapBadgeHtml = "";
  if (firstSnapIdx >= 0) {
    const sn = appStore.state.snapshots[firstSnapIdx];
    const refVal = isDps ? sn.teamActualDps || sn.teamDps : sn.baseWeightedSum || sn.teamDps;
    const curVal = isDps ? sim.teamActualDps || sim.teamDps : sim.baseWeightedSum || sim.teamDps;
    const diff = refVal > 0 ? curVal / refVal - 1 : 0;
    const isSame = Math.abs(diff) < 0.0005;
    const diffCls = isSame ? "" : diff >= 0.002 ? "pos" : diff <= -0.002 ? "neg" : "";
    const diffTxt = isSame ? "=0.0%" : `${diff >= 0 ? "+" : ""}${(diff * 100).toFixed(1)}%`;
    snapBadgeHtml = `<span class="compact-snap-badge mono ${diffCls}" title="当前配置对比方案 ${snapLabels[firstSnapIdx]}（点击展开方案对比）">较${snapLabels[firstSnapIdx]} ${diffTxt}</span>`;
  } else {
    snapBadgeHtml = `<span class="compact-snap-badge compact-snap-empty" title="点击展开并保存方案 A/B/C/D 对比">+ 存方案</span>`;
  }

  const curLang: LangCode = appStore.state.lang || "zh";

  if (mobilePill) {
    morphContainerHtml(
      mobilePill,
      `<span class="mobile-dps-val mono" data-no-i18n>${heroVal}</span>
       <span class="mobile-dps-unit">${isDps ? "/秒" : "/轮"}</span>
       <span class="mobile-dps-caret" aria-hidden="true">▾</span>`,
      { lang: curLang }
    );
  }

  if (!bar) return;

  const avatarsHtml = active
    .map((m) => renderAgentAvatar(m.ch.id, m.ch.n, m.ch.eb, "av-2xs"))
    .join("");

  const tlStale = Boolean(appStore.state.timelineStale);
  const tlCoupled = Boolean(appStore.state.env.timelineCoupled);
  const tlPillHtml = tlStale
    ? `<button type="button" class="compact-tl-pill is-stale" data-jump-timeline title="阵容或合轴参数已变更，手工排轴尚未重新同步（点击前往「02 合轴排轴」）">排轴待同步</button>`
    : tlCoupled
    ? `<button type="button" class="compact-tl-pill is-coupled" data-toggle-tl-couple aria-pressed="true" title="当前由「02 合轴排轴」自定义实轴驱动，点击一键切回稳态合轴">实轴驱动</button>`
    : `<button type="button" class="compact-tl-pill is-steady" data-toggle-tl-couple aria-pressed="false" title="当前为稳态合轴模式（与排行/多队/稀释一致），点击一键切换为实轴驱动">稳态合轴</button>`;

  morphContainerHtml(
    bar,
    `<div class="compact-bar-inner">
      <button type="button" class="compact-hero-trigger" data-open-drawer title="展开完整队伍总输出与方案对比面板">
        <span class="compact-stamp" data-no-i18n>TEAM OUTPUT</span>
        <span class="compact-hero-num">
          <span class="compact-hero-val" data-no-i18n>${heroVal}</span>
          <span class="compact-hero-unit">${heroUnit}</span>
        </span>
      </button>

      <div class="compact-metric-switch" role="group" aria-label="主口径切换">
        <button type="button" class="compact-ms-btn ${isDps ? "active" : ""}" aria-pressed="${isDps}" data-compact-metric="dps" title="DPS：每秒平均伤害（单轮总伤 ÷ 合轴循环秒数），反映实战通关速度" data-no-i18n>DPS</button>
        <button type="button" class="compact-ms-btn ${!isDps ? "active" : ""}" aria-pressed="${!isDps}" data-compact-metric="dpr" title="DPR：单轮完整爆发总伤害（不除以循环时间）" data-no-i18n>DPR</button>
      </div>

      ${tlPillHtml}

      <button type="button" class="compact-stats-strip" data-open-drawer title="展开完整队伍总输出与方案对比面板">
        <span class="compact-stat-chip compact-stat-sec">
          <span class="compact-stat-k" data-no-i18n>${secLabel}</span>
          <span class="compact-stat-v mono">${secVal}</span>
        </span>
        <span class="compact-stat-chip compact-stat-cyc" title="合轴压缩后的单轮实战循环耗时">
          <span class="compact-stat-v mono" data-no-i18n>${(sim.cycleSec || 0).toFixed(2)}s</span>
        </span>
        ${
          sim.activeCount > 0
            ? activeBoss?.mode === "shiyu"
              ? `<span class="compact-stat-chip compact-stat-da" title="${escHtml(compactEgTitle)}">
                  <span class="compact-stat-k">式舆5</span>
                  <span class="compact-stat-v mono">${fmtNum(eg.shiyuScore)} 分</span>
                </span>`
              : `<span class="compact-stat-chip compact-stat-da" title="${escHtml(compactEgTitle)}">
                  <span class="compact-stat-k">${eg.isAdversity ? "绝境" : "危局"}</span>
                  <span class="compact-stat-v mono">${fmtNum(eg.daTotalScore)} 分</span>
                </span>`
            : ""
        }
        ${avatarsHtml ? `<span class="compact-squad-avs" data-no-i18n>${avatarsHtml}</span>` : ""}
        <span class="compact-meta-badge mono" title="${escHtml(goldTip)}">${limGold} 限定金${!goldBd.hasLimitedS && sim.activeCount > 0 ? " · 零限S" : ""}</span>
        ${
          sim.activeCount > 0
            ? `<span class="compact-aa-dot ${aaAllOk ? "ok" : "warn"}" title="${aaAllOk ? `额外能力 ${sim.aaLitCount}/${sim.activeCount} 激活` : `额外能力 ${sim.aaLitCount}/${sim.activeCount} 未满`}"></span>`
            : ""
        }
        ${snapBadgeHtml}
      </button>

      <div class="compact-actions">
        <div class="compact-opt-group" role="group" aria-label="自动寻优选项">
          <label class="compact-opt-chk ${getOptIncludeWeapon() ? "is-checked" : ""}" title="开启后，一键寻优会同时为全队挑选最高伤音擎与驱动盘；取消勾选则仅优化驱动盘">
            <input type="checkbox" id="compactOptWepChk" ${getOptIncludeWeapon() ? "checked" : ""} ${autoDiscRunning ? "disabled" : ""}>
            <span>含音擎</span>
          </label>
          <label class="compact-opt-chk ${getOptFourStarOnly() ? "is-checked" : ""} ${!getOptIncludeWeapon() ? "is-disabled" : ""}" title="勾选后仅在四星(A级)满精音擎中寻优；不勾选则在全部音擎(S+A)中寻优">
            <input type="checkbox" id="compactOptFourStarChk" ${getOptFourStarOnly() ? "checked" : ""} ${autoDiscRunning || !getOptIncludeWeapon() ? "disabled" : ""}>
            <span>仅四星</span>
          </label>
          <button type="button" class="compact-act-btn compact-auto-btn has-icon ico-spark" id="compactAutoDiscBtn" ${autoDiscRunning ? "disabled" : ""} title="${escHtml(getGlobalAutoOptTipZh())}">
            <span class="compact-auto-txt">${getGlobalAutoOptLabelZh(autoDiscRunning)}</span>
          </button>
        </div>
        <button type="button" class="compact-act-btn compact-expand-btn" id="compactExpandBtn" data-open-drawer aria-controls="outputRail" aria-expanded="${outputDrawerOpen ? "true" : "false"}" title="展开完整队伍总输出面板">
          <span class="compact-expand-txt">展开总览</span>
          <span class="compact-expand-arrow" aria-hidden="true">▸</span>
        </button>
        <button type="button" class="compact-act-btn compact-pin-btn has-icon ico-pin" id="compactPinBtn" title="固定到右侧常驻显示" aria-label="固定到右侧常驻显示"></button>
      </div>
    </div>`,
    { lang: curLang }
  );

  if (bar.dataset.delegatedBound !== "1") {
    bar.dataset.delegatedBound = "1";
    bar.addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-jump-timeline]")) {
        switchStudioView("timeline");
        return;
      }
      if (target.closest("[data-toggle-tl-couple]")) {
        const next = !appStore.state.env.timelineCoupled;
        pushUndoSnapshot(next ? "开启实轴驱动" : "切回稳态合轴");
        appStore.state.env.timelineCoupled = next;
        ensureTimelineInitialized(false);
        refreshAllUI();
        showUndoableToast(
          next
            ? "✓ 已切换为「实轴驱动」：主 DPS 由 02 合轴排轴实时驱动"
            : "✓ 已切回「稳态合轴」：与强度排行 / 多队排班口径一致",
          "info"
        );
        return;
      }
      const metricBtn = target.closest<HTMLButtonElement>("[data-compact-metric]");
      if (metricBtn) {
        const next = metricBtn.dataset.compactMetric === "dpr" ? "dpr" : "dps";
        if (appStore.state.env.metricMode !== next) {
          appStore.state.env.metricMode = next;
          refreshAllUI();
        }
        return;
      }
      if (target.closest("#compactAutoDiscBtn")) {
        void handleGlobalAutoDiscOptimize();
        return;
      }
      if (target.closest("#compactPinBtn")) {
        toggleOutputPin();
        return;
      }
      if (target.closest("[data-open-drawer]")) {
        openOutputDrawer();
      }
    });
    bar.addEventListener("change", (ev) => {
      const target = ev.target as HTMLInputElement | null;
      if (!target) return;
      if (target.id === "compactOptWepChk") {
        appStore.state.optIncludeWeapon = target.checked;
        scheduleSaveWorkspace(150);
        syncGlobalOptControls();
      } else if (target.id === "compactOptFourStarChk") {
        appStore.state.optWeaponFourStarOnly = target.checked;
        scheduleSaveWorkspace(150);
        syncGlobalOptControls();
      }
    });
  }
}

function renderLiveTelemetryBar(sim: any) {
  const el = document.getElementById("liveTelemetryBar");
  if (!el) return;
  const curLang: LangCode = appStore.state.lang || "zh";
  const isDps = appStore.state.env.metricMode !== "dpr";
  const aaAllOk = sim.activeCount > 0 && sim.aaLitCount === sim.activeCount;
  const goldBd = analyzeTeamGoldCost(appStore.state.slots, CHAR_MAP, SC_WEPS);
  const limGold = goldBd.totalGold;
  const goldTip = formatTeamGoldTooltip(goldBd);
  const qa = sim.qaSwap;
  const bbShare = sim.baseWeightedSum > 0 ? sim.bangbooDmg / sim.baseWeightedSum : 0;

  const heroVal = isDps ? fmtNum(sim.teamActualDps) : fmtWan(sim.teamDpr);
  const heroUnit = isDps ? "/ 秒" : "/ 轮";
  const heroCaption = isDps ? "合轴后每秒伤害 (DPS)" : "一轮爆发总伤害 (DPR)";

  const activeBoss = resolveMatchedEndgamePreset(appStore.state.env);
  const eg = estimateEndgamePerformance(
    sim.teamActualDps || 0,
    sim.da3MinTotal || 0,
    appStore.state.env,
    getSquadEndgameMeta(sim)
  );
  const opsNote = eg.opsCappedReason ? `；${eg.opsCappedReason}` : "";
  const caNote = eg.counterAssistNote ? `；${eg.counterAssistNote}` : "";
  const mechNote = eg.mechanicDowntimeSummary ? `；${eg.mechanicDowntimeSummary}` : "";
  const bmStripTitle = activeBoss
    ? activeBoss.mode === "dummy"
      ? `已套用：${activeBoss.name}（全属性 0% 抗性、953 防、无场地 Buff；按危局 ${fmtWan(eg.daRefHp)} / 式舆 ${fmtWan(eg.shiyuRefHp)} 参考血线与 ${(eg.combatUptimeFactor * 100).toFixed(0)}% 有效输出率折算）；点击前往「07 敌人与环境」切换`
      : `已套用首领：${activeBoss.name}（有效输出率 ${(eg.combatUptimeFactor * 100).toFixed(0)}%，式舆约 ${eg.shiyuTimedOut ? ">300s 超时" : `${Math.round(eg.shiyuClearSec)}s`}${mechNote}${opsNote}${caNote}）；点击前往「07 敌人与环境」切换`
    : `当前为自定义环境（按危局 ${fmtWan(eg.daRefHp)} / 式舆 ${fmtWan(eg.shiyuRefHp)} 参考血线与 ${(eg.combatUptimeFactor * 100).toFixed(0)}% 有效输出率折算）；点击前往「07 敌人与环境」套用标准木桩或具体首领`;

  const shareRows = (sim.slotResults || []).map((r: any, i: number) => ({
    color: CHART_COLORS[i],
    pct: r.dpsShare * 100,
    name: r.ch.n,
    avatar: renderAgentAvatar(r.ch.id, r.ch.n, r.ch.eb, "av-xs")
  }));

  const maxPct = Math.max(1, ...shareRows.map((r: any) => r.pct), bbShare * 100);
  const tlStale = Boolean(appStore.state.timelineStale);
  const tlCoupled = Boolean(appStore.state.env.timelineCoupled);
  const railTlPillHtml = tlStale
    ? `<button type="button" class="rail-tl-pill is-stale" data-rail-jump="timeline" title="手工排轴尚未按最新阵容重新同步，点击前往「02 合轴排轴」">排轴待同步</button>`
    : tlCoupled
    ? `<button type="button" class="rail-tl-pill is-coupled" data-rail-toggle-tl aria-pressed="true" title="当前由自定义实轴驱动，点击一键切回稳态合轴">实轴驱动</button>`
    : `<button type="button" class="rail-tl-pill is-steady" data-rail-toggle-tl aria-pressed="false" title="当前为稳态合轴（与排行/多队一致），点击一键切换实轴驱动">稳态合轴</button>`;

  morphContainerHtml(
    el,
    `<div class="tele-top-row">
      <span class="tele-title">队伍总输出</span>
      <div class="metric-switch" role="group" aria-label="主口径切换">
        <button type="button" class="metric-switch-btn ${isDps ? "active" : ""}" aria-pressed="${isDps}" data-set-metric="dps" title="每秒平均伤害（含合轴省帧压缩）">每秒 DPS</button>
        <button type="button" class="metric-switch-btn ${!isDps ? "active" : ""}" aria-pressed="${!isDps}" data-set-metric="dpr" title="单轮完整爆发总伤害">单轮 DPR</button>
      </div>
    </div>

    <div class="tele-hero-metric">
      <span class="tele-hero-caption">${heroCaption}</span>
      <div class="tele-hero-number">
        <span class="tele-hero-val" data-no-i18n>${heroVal}</span>
        <span class="tele-hero-unit">${heroUnit}</span>
      </div>
    </div>

    <div class="tele-badges">
      <span class="badge b-info mono" title="${escHtml(goldTip)}">${limGold} 限定金${!goldBd.hasLimitedS && sim.activeCount > 0 ? " · 零限S" : ""}</span>
      ${
        sim.activeCount > 0
          ? `<span class="badge ${aaAllOk ? "b-ok" : "b-warn"}">${aaAllOk ? `额外能力 ${sim.aaLitCount}/${sim.activeCount} 激活` : `额外能力 ${sim.aaLitCount}/${sim.activeCount} 未满`}</span>`
          : ""
      }
      ${railTlPillHtml}
      <button type="button" class="tele-share-mini-btn" id="railShareBtn" title="复制分享链接">复制分享链接</button>
    </div>

    <dl class="tele-sub-metrics">
      <div class="tele-stat-cell">
        <dt class="tele-stat-label">${isDps ? "单轮总伤 DPR" : "真实每秒 DPS"}</dt>
        <dd class="tele-stat-val">${isDps ? fmtWan(sim.teamDpr) : fmtNum(sim.teamActualDps)}</dd>
        <dd class="tele-stat-note" title="全队总输出 ÷ 主C单人无拐输出">较单人放大 ${(sim.teamVsSolo || 1).toFixed(2)}×</dd>
      </div>
      <div class="tele-stat-cell">
        <dt class="tele-stat-label">一轮循环耗时</dt>
        <dd class="tele-stat-val" data-no-i18n>${(sim.cycleSec || 0).toFixed(2)}s</dd>
        <dd class="tele-stat-note" title="利用角色脱手帧同屏并行省下的循环时间">合轴省 ${(qa?.savedOverlapSec || 0).toFixed(1)}s</dd>
      </div>
      <div class="tele-stat-cell">
        <dt class="tele-stat-label">危局3分钟预估</dt>
        <dd class="tele-stat-val">${fmtWan(sim.da3MinTotal)}</dd>
        <dd class="tele-stat-note">约 ${Math.max(1, (180 / Math.max(6, sim.cycleSec || 18))).toFixed(1)} 轮循环</dd>
      </div>
    </dl>

    ${
      sim.activeCount > 0
        ? (() => {
            const ceil = getMemoizedCeilingAnalysis(sim);
            const tc = ceil.theoreticalCeiling;
            const sens = ceil.executionSensitivity;
            const isShiyu = ceil.mode === "shiyu";
            const ceilVal = isShiyu ? tc.ceilingShiyuScore : tc.ceilingDaScore;
            const p90Val = isShiyu ? sens.p90.shiyuScore : sens.p90.daScore;
            const p50Val = isShiyu ? sens.p50.shiyuScore : sens.p50.daScore;
            const highCliff = sens.cliffWarnings.find((w) => w.severity === "high" || w.severity === "warn");
            const srcTag = tc.frameSource === "blk_exact" ? ".blk实帧" : "60fps校准";
            return `
      <div class="tele-benchmark-strip" title="${escHtml(bmStripTitle)}">
        <button type="button" class="tele-bm-cell" data-rail-jump="env">
          <span class="tele-bm-k">${eg.isAdversity ? "危局绝境" : "危局参考线"}</span>
          <span class="tele-bm-v mono">${fmtNum(eg.daTotalScore)} 分</span>
          <span class="tele-bm-tag ${eg.daTierClass}">${escHtml(eg.daTierLabel)}</span>
        </button>
        <button type="button" class="tele-bm-cell" data-rail-jump="env">
          <span class="tele-bm-k">式舆5单间</span>
          <span class="tele-bm-v mono">${fmtNum(eg.shiyuScore)} 分</span>
          <span class="tele-bm-tag ${eg.shiyuGradeClass}">${escHtml(eg.shiyuGradeLabel)}</span>
        </button>
      </div>
      <div class="tele-ceiling-strip" style="margin-top:6px;padding:7px 9px;border-radius:10px;border:1px solid var(--border);background:color-mix(in srgb,var(--surface-2,var(--card)) 82%,transparent);font-size:11px;">
        <div class="row" style="justify-content:space-between;gap:6px;flex-wrap:wrap;">
          <strong>理论极限上限 <span class="badge b-info mono" style="font-size:10px;">${srcTag}</span></strong>
          <span class="mono" style="color:var(--primary);font-weight:800;">${fmtNum(ceilVal)} 分 · 时停省 ${tc.timerFreezeSavedSec.toFixed(1)}s</span>
        </div>
        <div class="muted mono" style="margin-top:3px;line-height:1.4;">
          实战区间 P90~P50：${fmtNum(p90Val)} ~ ${fmtNum(p50Val)}（波动 ${sens.practicalSpreadPct.toFixed(1)}%）
        </div>
        ${
          highCliff
            ? `<div class="badge ${highCliff.severity === "high" ? "b-warn" : "b-info"}" style="margin-top:4px;font-size:10.5px;" title="${escHtml(highCliff.detail)}">断轴悬崖：${escHtml(highCliff.title)}</div>`
            : ""
        }
      </div>
    `;
          })()
        : ""
    }

    <div class="tele-share-footer">
      <div class="tele-share-head">
        <span>输出占比</span>
        <span class="mono">${SWAP_PRESETS[appStore.state.env.swapConfig?.preset]?.name || "自定义合轴"}</span>
      </div>
      <div class="tele-share-rows">
        ${
          shareRows.length > 0
            ? shareRows
                .map(
                  (r: any) => `
              <div class="tele-share-row" style="--lg-c:${r.color};" title="${escHtml(r.name)}: ${r.pct.toFixed(1)}%">
                ${r.avatar}
                <span class="tele-share-track"><span class="tele-share-fill" style="width:${((r.pct / maxPct) * 100).toFixed(1)}%"></span><span class="tele-legend-name">${escHtml(r.name)}</span></span>
                <span class="tele-legend-pct mono" data-no-i18n>${r.pct.toFixed(1)}%</span>
              </div>`
                )
                .join("")
            : `<span class="muted">暂无上阵代理人</span>`
        }
        ${
          bbShare > 0.002
            ? `<div class="tele-share-row bb" style="--lg-c:var(--chart-5);" title="邦布: ${(bbShare * 100).toFixed(1)}%">
                <span class="tele-bb-tag" data-no-i18n>BB</span>
                <span class="tele-share-track"><span class="tele-share-fill" style="width:${((bbShare * 100 / maxPct) * 100).toFixed(1)}%"></span><span class="tele-legend-name">邦布</span></span>
                <span class="tele-legend-pct mono" data-no-i18n>${(bbShare * 100).toFixed(1)}%</span>
              </div>`
            : ""
        }
      </div>
    </div>`,
    { lang: curLang }
  );

  if (el.dataset.delegatedBound !== "1") {
    el.dataset.delegatedBound = "1";
    el.addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const metricBtn = target.closest<HTMLButtonElement>("[data-set-metric]");
      if (metricBtn) {
        const next = metricBtn.dataset.setMetric === "dpr" ? "dpr" : "dps";
        if (appStore.state.env.metricMode !== next) {
          appStore.state.env.metricMode = next;
          refreshAllUI();
        }
        return;
      }
      if (target.closest("#railShareBtn")) {
        void copyCurrentShareUrl();
        return;
      }
      if (target.closest("[data-rail-toggle-tl]")) {
        const next = !appStore.state.env.timelineCoupled;
        pushUndoSnapshot(next ? "开启实轴驱动" : "切回稳态合轴");
        appStore.state.env.timelineCoupled = next;
        ensureTimelineInitialized(false);
        refreshAllUI();
        showUndoableToast(
          next
            ? "✓ 已切换为「实轴驱动」：主 DPS 由 02 合轴排轴实时驱动"
            : "✓ 已切回「稳态合轴」：与强度排行 / 多队排班口径一致",
          "info"
        );
        return;
      }
      const jumpBtn = target.closest<HTMLButtonElement>("[data-rail-jump]");
      if (jumpBtn) {
        const next = (jumpBtn.dataset.railJump as StudioViewTab) || "env";
        switchStudioView(next);
      }
    });
  }
}

function renderStudioNavBar(sim: any) {
  const nav = document.getElementById("studioNavBar");
  if (!nav) return;
  nav.setAttribute("role", "tablist");
  const cur = appStore.state.studioView || "build";
  const curLang: LangCode = appStore.state.lang || "zh";
  const vaultCount = Object.keys(enkaVault.agents || {}).length;
  const aaWarn = sim.activeCount > 0 && sim.aaLitCount < sim.activeCount ? 1 : 0;
  const tlStale = Boolean(appStore.state.timelineStale);

  const tabs: Array<{ id: StudioViewTab; step: number; label: string; ico: string; count?: string; warn?: boolean }> = [
    { id: "build", step: 1, label: "配队配装", ico: "ico-squad", count: `${sim.activeCount || 0}/3` },
    { id: "timeline", step: 2, label: "合轴排轴", ico: "ico-timeline", count: tlStale ? "!" : `${(sim.cycleSec || 0).toFixed(1)}s`, warn: tlStale },
    { id: "diag", step: 3, label: "伤害分析", ico: "ico-chart", count: aaWarn ? "!" : undefined, warn: Boolean(aaWarn) },
    { id: "eval", step: 4, label: "养成收益", ico: "ico-growth" },
    { id: "rank", step: 5, label: "强度排行", ico: "ico-trophy" },
    { id: "planner", step: 6, label: "多队排班", ico: "ico-planner" },
    { id: "env", step: 7, label: "敌人环境", ico: "ico-target" },
    { id: "wiki", step: 8, label: "机制百科", ico: "ico-book" }
  ];

  morphContainerHtml(
    nav,
    `${tabs
      .map(
        (t) => `
      <button type="button" role="tab" aria-selected="${cur === t.id}" class="studio-tab has-icon ${t.ico} ${cur === t.id ? "active" : ""}" data-studio-tab="${t.id}" data-morph-key="tab-${t.id}" title="${t.label}">
        <span class="tab-step" data-no-i18n>${String(t.step).padStart(2, "0")}</span>
        <span class="tab-label">${t.label}</span>
        ${t.count ? `<span class="tab-count ${t.warn ? "warn" : ""}" data-no-i18n>${t.count}</span>` : ""}
      </button>
    `
      )
      .join("")}
    <span class="studio-nav-spacer" aria-hidden="true" data-morph-key="nav-spacer"></span>
    <button type="button" role="tab" aria-selected="${cur === "enka"}" class="studio-tab util has-icon ico-sync ${cur === "enka" ? "active" : ""}" data-studio-tab="enka" data-morph-key="tab-enka" title="UID 展柜同步">
      <span class="tab-label">UID 展柜</span>
      <span class="tab-count" data-no-i18n>${vaultCount > 0 ? `${vaultCount}` : "Sync"}</span>
    </button>
    <button type="button" role="tab" aria-selected="${cur === "all"}" class="studio-tab util has-icon ico-expand ${cur === "all" ? "active" : ""}" data-studio-tab="all" data-morph-key="tab-all" title="全部展开">
      <span class="tab-label">全部展开</span>
    </button>`,
    { lang: curLang }
  );

  if (nav.dataset.delegatedBound !== "1") {
    nav.dataset.delegatedBound = "1";
    nav.addEventListener("click", (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-studio-tab]");
      if (!btn) return;
      const next = (btn.dataset.studioTab as StudioViewTab) || "build";
      switchStudioView(next, true);
    });
    bindTablistKeyboard(nav);
  }
}

// ============================================================================
// Active Lineup Deck & 4-Track Tape Snapshot Memory Bank (A / B / C / D)
// ============================================================================
function buildSnapshotObject(sim: any, customTitle?: string) {
  const names =
    appStore.state.slots
      .filter((s) => s?.cid && CHAR_MAP[s.cid])
      .map((s) => CHAR_MAP[s!.cid].n)
      .join("+") || "空编队";
  const spName = SWAP_PRESETS[appStore.state.env.swapConfig?.preset]?.tag || "自定轴";
  const compactEnv = deepClone(appStore.state.env);
  delete compactEnv.timelineAnalysis;
  delete compactEnv.timelineBlocks;
  delete compactEnv.timelineAutoSig;
  delete compactEnv.timelineAutoManaged;
  return {
    title: customTitle || `${names} [${spName}]`,
    teamDps: sim.teamDps,
    teamActualDps: sim.teamActualDps,
    teamDpr: sim.teamDpr,
    baseWeightedSum: sim.baseWeightedSum,
    cycleSec: sim.cycleSec,
    slots: deepClone(appStore.state.slots),
    env: compactEnv,
    timelineBlocks: deepClone(appStore.state.timelineBlocks),
    timelineDirty: Boolean(appStore.state.timelineDirty),
    timelineStale: Boolean(appStore.state.timelineStale)
  };
}

function renderSnapshotBar(sim: any) {
  const el = document.getElementById("snapshotBar");
  if (!el) return;
  const curLang: LangCode = appStore.state.lang || "zh";
  const active = getActiveMembersForUI();
  const bb = BANGBOO_MAP[appStore.state.env.bangbooId];
  const labels = ["A", "B", "C", "D"];
  const curVal = sim.teamDps || 0;

  morphContainerHtml(
    el,
    `<div class="memory-head">
      <span class="tele-eyebrow"><span class="tele-title">当前编队</span></span>
      <button type="button" class="btn btn-xs btn-ghost" id="hudOpenRosterBtn">切换编队 / 搜队 ▾</button>
    </div>

    <div class="telemetry-squad">
      ${
        active.length > 0
          ? active
              .map((m) => {
                const w = SC_WEPS[m.cfg.wid];
                const ref = m.cfg.ref ?? 1;
                const elemHex = getElemAccentHex(m.ch.eb, m.ch.id);
                const bustUrl = getAgentSplashUrl(m.ch.id);
                const fullUrl = getAgentFullArtUrl(m.ch.id);
                const artUrl = bustUrl || fullUrl;
                return `
                  <button type="button" class="squad-pill ${artUrl ? "has-art" : ""}" style="--slot-elem:${elemHex};" data-hud-jump="build" data-morph-key="sq-${m.slotIdx}-${m.ch.id}" title="点击定位配装台 · ${escHtml(m.ch.n)}">
                    ${
                      artUrl
                        ? `<span class="squad-pill-bg" data-no-i18n="1"><img class="squad-pill-art" style="${getAgentPortraitStyleAttr(m.ch.id)}" src="${escHtml(artUrl)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer" ${bustUrl && fullUrl && bustUrl !== fullUrl ? `data-alt-src="${escHtml(fullUrl)}"` : ""} onerror="if(this.dataset.altSrc){this.src=this.dataset.altSrc;this.removeAttribute('data-alt-src');this.classList.add('is-full');}else{this.parentElement.style.display='none';this.closest('.squad-pill').classList.remove('has-art');}"></span>`
                        : ""
                    }
                    <span class="squad-pos-tag" data-no-i18n>0${m.slotIdx + 1}</span>
                    <span class="squad-pill-copy">
                      <span class="squad-pill-name">${escHtml(m.ch.n)}</span>
                      <span class="squad-meta mono" data-no-i18n>${m.ch.r} · M${m.m}${w ? ` · R${ref}` : ""}</span>
                    </span>
                    ${w ? `<span class="squad-wep-chip">${renderWeaponThumb(w.id, w.n, w.r, "wep-xs")}</span>` : ""}
                  </button>
                `;
              })
              .join("")
          : `<span class="muted">当前未上阵角色</span>`
      }
      ${
        bb && bb.id !== "none"
          ? `<button type="button" class="squad-pill squad-pill-bb" data-hud-jump="build" data-morph-key="sq-bb" title="点击定位 4号位邦布星级配置">${renderBangbooAvatar(bb.id, bb.n, bb.r, bb.elem, "bb-xs")}<span class="squad-meta">邦布</span><span>${escHtml(bb.n)}</span><span class="squad-meta mono" data-no-i18n>${appStore.state.env.bangbooStar ?? getDefaultBangbooStar(bb)}★</span></button>`
          : ""
      }
    </div>

    <div class="snap-bank-header">
      <span class="snap-bank-title">方案对比</span>
      <span class="snap-bank-hint">存档当前配置，支持覆盖/改名/一键回档（可撤销）</span>
    </div>
    <div class="snap-grid">
      ${(() => {
        const filledVals = (appStore.state.snapshots || [])
          .filter(Boolean)
          .map((s: any) =>
            appStore.state.env.metricMode === "dpr"
              ? s.baseWeightedSum || s.teamDps || 0
              : s.teamActualDps || s.teamDps || 0
          );
        const maxSnapVal = filledVals.length >= 2 ? Math.max(...filledVals) : 0;

        return labels
          .map((lb, idx) => {
            const sn = appStore.state.snapshots[idx];
            if (!sn) {
              return `
                <button type="button" class="snap-card empty" data-snap-save="${idx}" data-morph-key="snap-${idx}" title="点击存入当前配装">
                  <span class="snap-slot-key" data-no-i18n>${lb}</span>
                  <span class="snap-empty-txt">+ 存档</span>
                </button>
              `;
            }
            const refVal =
              appStore.state.env.metricMode === "dpr"
                ? sn.baseWeightedSum || sn.teamDps
                : sn.teamActualDps || sn.teamDps;
            const diff = curVal > 0 ? refVal / curVal - 1 : 0;
            const isSame = Math.abs(diff) < 0.0005;
            const isTop = maxSnapVal > 0 && Math.abs(refVal - maxSnapVal) < 0.5;
            const diffCls = isSame ? "eq" : diff >= 0.002 ? "pos" : diff <= -0.002 ? "neg" : "";
            const diffStr = isSame
              ? "与当前一致"
              : diff > 0
              ? `较当前 +${(diff * 100).toFixed(1)}%`
              : `较当前 ${(diff * 100).toFixed(1)}%`;
            const diffTitle = isSame
              ? `方案 ${lb} 与当前配置输出一致`
              : `方案 ${lb} 相对当前配置 ${diff > 0 ? "高" : "低"} ${Math.abs(diff * 100).toFixed(1)}%`;
            const snapAvs = (sn.slots || [])
              .filter((s: any) => s?.cid && CHAR_MAP[s.cid])
              .map((s: any) => {
                const sc = CHAR_MAP[s.cid];
                return renderAgentAvatar(sc.id, sc.n, sc.eb, "av-2xs");
              })
              .join("");
            return `
              <div class="snap-card filled ${isSame ? "is-current" : ""} ${isTop ? "is-best" : ""}" data-morph-key="snap-${idx}">
                <div class="snap-main" role="button" tabindex="0" data-snap-load="${idx}" title="点击回档方案 ${lb}（回档前自动备份当前状态至撤销栈）">
                  <div class="snap-title-row">
                    <span class="snap-slot-key" data-no-i18n>${lb}</span>
                    ${snapAvs ? `<span class="qp-avatar-stack" data-no-i18n>${snapAvs}</span>` : ""}
                    <span class="snap-title-txt">${escHtml(sn.title)}</span>
                    ${isTop ? `<span class="snap-best-tag">最高</span>` : ""}
                  </div>
                  <div class="snap-metrics-row mono">
                    <span data-no-i18n>${fmtNum(sn.teamActualDps)}/s</span>
                    <span class="snap-sep">·</span>
                    <span>${fmtWan(sn.teamDpr)}</span>
                  </div>
                </div>
                <div class="snap-card-foot">
                  <span class="snap-diff mono ${diffCls}" title="${escHtml(diffTitle)}">${diffStr}</span>
                  <div class="snap-card-actions">
                    <button type="button" class="snap-act-btn" data-snap-overwrite="${idx}" title="用当前配置覆盖方案 ${lb}">覆盖</button>
                    <button type="button" class="snap-act-btn" data-snap-rename="${idx}" title="重命名方案 ${lb}">改名</button>
                  </div>
                </div>
                <button type="button" class="snap-del" data-snap-clear="${idx}" aria-label="清除方案 ${lb}" title="清除快照">×</button>
              </div>
            `;
          })
          .join("");
      })()}
    </div>`,
    { lang: curLang }
  );

  if (el.dataset.delegatedBound !== "1") {
    el.dataset.delegatedBound = "1";
    const refreshSnapPanels = (anchorBtn: HTMLElement | null) => {
      scheduleSaveWorkspace(100);
      const curSim = appStore.lastSimResult;
      if (!curSim) return;
      runWithPreservedScroll(
        () => {
          renderSnapshotBar(curSim);
          renderCompactTelemetryBar(curSim);
        },
        { anchorEl: anchorBtn, lockEls: [el] }
      );
    };
    const loadSnap = (idx: number) => {
      const sn = appStore.state.snapshots[idx];
      if (!sn) return;
      pushUndoSnapshot(`回档方案 ${labels[idx]}`);
      const baseEnv = makeInitialState().env;
      const loadedEnv = deepClone(sn.env || {});
      delete loadedEnv.timelineAnalysis;
      delete loadedEnv.timelineBlocks;
      delete loadedEnv.timelineAutoSig;
      delete loadedEnv.timelineAutoManaged;
      appStore.state.slots = deepClone(sn.slots);
      appStore.state.env = {
        ...baseEnv,
        metricMode: appStore.state.env.metricMode || baseEnv.metricMode,
        ...loadedEnv,
        timelineAnalysis: null
      };
      appStore.state.timelineBlocks = deepClone(sn.timelineBlocks || []);
      appStore.state.timelineDirty = Boolean(sn.timelineDirty);
      appStore.state.timelineStale = Boolean(sn.timelineStale);
      refreshAllUI();
      showUndoableToast(`✓ 已回档方案 ${labels[idx]}（${sn.title}）`);
    };

    el.addEventListener("click", async (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const curSim = appStore.lastSimResult;
      if (target.closest("#hudOpenRosterBtn")) {
        appStore.state.pickerCollapsed = false;
        switchStudioView("build");
        refreshPickerVisibilityOnly();
        cancelPendingScrollGuard();
        document.getElementById("sec01")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (target.closest("[data-hud-jump]")) {
        switchStudioView("build");
        cancelPendingScrollGuard();
        document.getElementById("sec03")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      const saveBtn = target.closest<HTMLButtonElement>("[data-snap-save]");
      if (saveBtn && curSim) {
        const idx = Number(saveBtn.dataset.snapSave);
        appStore.state.snapshots[idx] = buildSnapshotObject(curSim);
        refreshSnapPanels(saveBtn);
        showStudioToast(`✓ 已存档当前配置至方案 ${labels[idx]}`, { tone: "ok" });
        return;
      }
      const ovBtn = target.closest<HTMLButtonElement>("[data-snap-overwrite]");
      if (ovBtn && curSim) {
        ev.stopPropagation();
        const idx = Number(ovBtn.dataset.snapOverwrite);
        pushUndoSnapshot(`覆盖方案 ${labels[idx]}`);
        appStore.state.snapshots[idx] = buildSnapshotObject(curSim);
        refreshSnapPanels(ovBtn);
        showUndoableToast(`✓ 已用当前配置覆盖方案 ${labels[idx]}`);
        return;
      }
      const renBtn = target.closest<HTMLButtonElement>("[data-snap-rename]");
      if (renBtn) {
        ev.stopPropagation();
        const idx = Number(renBtn.dataset.snapRename);
        const sn = appStore.state.snapshots[idx];
        if (!sn) return;
        const nextName = await showStudioPrompt({
          title: `重命名方案 ${labels[idx]}`,
          defaultValue: sn.title || "",
          placeholder: "输入方案备注名（如：M2专武 / 穿透5号盘）",
          confirmLabel: "保存名称",
          cancelLabel: "取消"
        });
        if (nextName === null) return;
        const trimmed = nextName.trim();
        if (trimmed) {
          sn.title = trimmed;
          refreshSnapPanels(renBtn);
        }
        return;
      }
      const clrBtn = target.closest<HTMLButtonElement>("[data-snap-clear]");
      if (clrBtn) {
        ev.stopPropagation();
        const idx = Number(clrBtn.dataset.snapClear);
        pushUndoSnapshot(`清除方案 ${labels[idx]}`);
        appStore.state.snapshots[idx] = null;
        refreshSnapPanels(clrBtn);
        showUndoableToast(`已清除方案 ${labels[idx]}`, "info");
        return;
      }
      const loadBtn = target.closest<HTMLElement>("[data-snap-load]");
      if (loadBtn) {
        loadSnap(Number(loadBtn.dataset.snapLoad));
      }
    });

    el.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      const loadBtn = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-snap-load]");
      if (!loadBtn) return;
      ev.preventDefault();
      loadSnap(Number(loadBtn.dataset.snapLoad));
    });
  }
}

// ============================================================================
// Quick Formula Ribbon (1-Click Meta Squad Switcher Above the Fold)
// ============================================================================
function renderQuickPresetRibbon() {
  const ribbon = document.getElementById("quickPresetRibbon");
  if (!ribbon) return;

  if (!appStore.state.pickerCollapsed) {
    ribbon.innerHTML = "";
    ribbon.hidden = true;
    return;
  }
  ribbon.hidden = false;

  const curIds = appStore.state.slots.map((s) => s?.cid || "").join("-");
  const featured = PRESET_TEAMS.slice(0, 8);

  ribbon.innerHTML = `
    <div class="quick-preset-bar">
      <span class="quick-preset-label">热门速切编队</span>
      ${featured
        .map((p) => {
          const pIds = (p.slots || []).map((s) => s[0]).join("-");
          const isCur = pIds === curIds;
          const shortTitle = p.name.match(/【(.+?)】/)?.[1] || p.name.slice(0, 8);
          const stackHtml = (p.slots || [])
            .slice(0, 3)
            .map((s) => {
              const c = CHAR_MAP[s[0]];
              return c ? renderAgentAvatar(c.id, c.n, c.eb, "av-xs") : "";
            })
            .join("");
          return `
            <button type="button" class="qp-chip ${isCur ? "active" : ""}" data-quick-preset="${escHtml(p.id)}" title="${escHtml(p.name)}">
              <span class="qp-avatar-stack">${stackHtml}</span>
              <span>${escHtml(shortTitle)}</span>
            </button>
          `;
        })
        .join("")}
      <button type="button" class="btn btn-xs btn-ghost" id="ribbonOpenManualBtn" style="margin-left:auto;">自由选人 / Box智能搜队 ▸</button>
    </div>
  `;

  ribbon.querySelectorAll<HTMLButtonElement>("[data-quick-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = PRESET_TEAMS.find((x) => x.id === btn.dataset.quickPreset);
      if (p) {
        applyPresetTeam(p);
        showUndoableToast(`✓ 已切换配队：${p.name}`);
      }
    });
  });

  ribbon.querySelector("#ribbonOpenManualBtn")?.addEventListener("click", () => {
    appStore.state.pickerCollapsed = false;
    appStore.state.pickerTab = "manual";
    ribbon.hidden = true;
    ribbon.replaceChildren();
    sectionRenderedSig.quickRibbon = "";
    refreshPickerVisibilityOnly();
  });
}

// ============================================================================
// Section 01: Team Builder, Universal Shells & Box Finder
// ============================================================================
function buildRosterSearchMeta(c: any, _lang: LangCode): { name: string; search: string } {
  return buildAgentSearchMeta(c);
}

function filterRosterNodes(
  container: HTMLElement | null,
  itemSelector: string,
  query: string,
  role: string,
  elem: string
): number {
  if (!container) return 0;
  const q = (query || "").trim().toLowerCase();
  const items = Array.from(container.querySelectorAll<HTMLElement>(itemSelector));
  let shown = 0;
  items.forEach((el, idx) => {
    const allowed =
      (role === "ALL" || el.dataset.role === role) &&
      (elem === "ALL" || el.dataset.elem === elem);
    // Rank name prefix > name substring > camp / specialty / element without
    // hiding secondary hits (so e.g. searching "火" keeps all Fire agents visible
    // and combined role/elem filters never yield false empty results).
    let score = 0;
    if (allowed && q) {
      const names = (el.dataset.name || "").split("|");
      const rest = el.dataset.search || "";
      if (names.some((n) => n.startsWith(q))) score = 0;
      else if (names.some((n) => n.includes(q))) score = 1;
      else if (rest.includes(q)) score = 2;
      else score = -1;
    }
    const ok = allowed && score >= 0;
    el.hidden = !ok;
    if (ok) {
      el.style.order = String(score * 1000 + idx);
      shown += 1;
    }
  });
  return shown;
}

function renderFinderResultsHtml(found: any[], loading: boolean): string {
  if (found.length === 0) {
    return `<div class="muted" style="padding:12px;">${loading ? "Web Worker 正在后台高速推演全部可行三人配队与合轴化学反应..." : "当前 Box 与筛选条件下未找到满足要求的三人编队，请放宽金数限制或勾选更多角色。"}</div>`;
  }
  return found
    .map((item, idx) => {
      const trioAvs = (item.slots || [])
        .map((s: any) => {
          const fc = CHAR_MAP[s.cid];
          return fc ? `<span class="preset-member-chip">${renderAgentAvatar(fc.id, fc.n, fc.eb, "av-2xs")}<span>${escHtml(fc.n)}</span></span>` : "";
        })
        .join("");
      return `
        <div class="preset-card" role="button" tabindex="0" data-load-found="${idx}" aria-label="上阵 ${escHtml(item.names)}">
          <div class="row" style="justify-content:space-between;">
            <span class="badge b-ok">TOP ${idx + 1} · 额外能力 ${item.aaLitCount}/3</span>
            <span class="badge">${item.limGold}限定金</span>
          </div>
          <div class="preset-title">${escHtml(item.names)}</div>
          <div class="preset-trio">${trioAvs}</div>
          <div class="mono" style="font-size:12px;font-weight:700;color:var(--primary);">预估主指标: ${fmtNum(item.teamDps)} (轴长 ${item.cycleSec.toFixed(1)}s)</div>
          <div class="muted" style="font-size:11px;margin-top:4px;">分摊: ${item.shares.map((s: any) => `${s.n} ${Math.round(s.pct * 100)}%`).join(" / ")}</div>
        </div>
      `;
    })
    .join("");
}

function bindFinderLoadCards(container: ParentNode, wrap: HTMLElement): void {
  container.querySelectorAll<HTMLElement>("[data-load-found]").forEach((card) => {
    const activate = () => {
      const item = (wrap as any)._foundCache?.[Number(card.dataset.loadFound)];
      if (!item) return;
      pushUndoSnapshot(`搜队上阵：${item.names}`);
      appStore.state.slots = item.slots.map((s: any) => {
        const vaultRec = appStore.state.finderUseVault ? enkaVault.agents[s.cid] : null;
        if (vaultRec) {
          const syncedSlot = syncedRecordToSlotConfig(vaultRec, makeDefaultSlot);
          if (syncedSlot) return syncedSlot;
        }
        return makeDefaultSlot(s.cid, s.m, s.wid, s.ref, s.fourPc);
      });
      if (appStore.state.timelineDirty) {
        appStore.state.timelineStale = true;
        ensureTimelineInitialized(false);
      } else {
        ensureTimelineInitialized(true);
      }
      refreshAllUI();
      showUndoableToast(`✓ 已上阵搜队方案：${item.names}`);
    };
    card.addEventListener("click", activate);
    bindCardKeyboardActivation(card, activate);
  });
}

function renderSection01Picker() {
  const wrap = document.getElementById("sec01Body");
  if (!wrap) return;
  const curLang: LangCode = appStore.state.lang || "zh";

  if (!["presets", "manual", "finder"].includes(appStore.state.pickerTab)) {
    appStore.state.pickerTab = "presets";
  }

  const tabs = [
    { id: "presets", label: `热门与自定义公式配队 (${PRESET_TEAMS.length})` },
    { id: "manual", label: `自由选人 + 万能双拐底盘 (${SC_CHARS.length}名角色)` },
    { id: "finder", label: "我的Box智能搜队器" }
  ];

  let inner = "";
  if (appStore.state.pickerTab === "presets") {
    const cats = ["ALL", ...new Set(PRESET_TEAMS.map(p => p.cat))];
    const list = appStore.state.presetCat === "ALL" ? PRESET_TEAMS : PRESET_TEAMS.filter(p => p.cat === appStore.state.presetCat);
    const curIds = appStore.state.slots.map(s => s?.cid || "").join("-");

    inner = `
      <div class="row" style="justify-content:space-between;margin-bottom:10px;gap:8px;">
        <div class="pill-bar">
          ${cats.map(c => `<button type="button" class="pill ${appStore.state.presetCat === c ? "active" : ""}" data-pcat="${escHtml(c)}">${c === "ALL" ? "全部流派" : escHtml(c)}</button>`).join("")}
        </div>
        <button type="button" class="btn btn-primary" id="quickSavePresetBtn">+ 将当前编队存为自定义公式队</button>
      </div>
      <div class="preset-grid">
        ${list.map(p => {
          const pIds = (p.slots || []).map(s => s[0]).join("-");
          const activeCls = pIds === curIds ? "active" : "";
          const bbName = BANGBOO_MAP[p.bangboo]?.n || "咔嚓仔";
          const trioHtml = (p.slots || [])
            .map((s) => {
              const c = CHAR_MAP[s[0]];
              return c
                ? `<span class="preset-member-chip">${renderAgentAvatar(c.id, c.n, c.eb, "av-2xs")}<span>${escHtml(c.n)}</span></span>`
                : "";
            })
            .join("");
          return `
            <div class="preset-card ${activeCls}" role="button" tabindex="0" data-apply-preset="${escHtml(p.id)}" aria-label="上阵 ${escHtml(p.name)}">
              <div class="row" style="justify-content:space-between;">
                <span class="preset-cat">${escHtml(p.cat)}</span>
                <span class="badge b-info">${escHtml(p.tag)}</span>
              </div>
              <div class="preset-title">${escHtml(p.name)}</div>
              <div class="preset-trio">${trioHtml}</div>
              <div class="preset-desc">${escHtml(p.desc)}</div>
              <div class="preset-foot">
                <span>邦布: ${escHtml(bbName)}</span>
                <span class="link-txt">点击上阵 ↗</span>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  } else if (appStore.state.pickerTab === "manual") {
    const chars = SC_CHARS;
    const activeCids = new Set(appStore.state.slots.map(s => s?.cid).filter(Boolean));

    inner = `
      <div class="subbox" style="margin-bottom:10px;">
        <div class="row" style="justify-content:space-between;gap:8px;">
          <div class="row" style="gap:6px;">
            <span style="font-size:12px;font-weight:700;">点击下方角色卡上阵至：</span>
            ${[0, 1, 2].map(idx => {
              const curChar = appStore.state.slots[idx]?.cid ? CHAR_MAP[appStore.state.slots[idx]!.cid] : null;
              const curName = curChar ? curChar.n : "空位";
              return `<button class="pill pill-with-av ${appStore.state.manualTargetSlot === idx ? "active" : ""}" data-target-slot="${idx}">${curChar ? renderAgentAvatar(curChar.id, curChar.n, curChar.eb, "av-2xs") : ""}<span>${idx + 1}号位 (${escHtml(curName)})</span></button>`;
            }).join("")}
          </div>
          <div class="row" style="gap:6px;">
            <button class="btn btn-primary" id="autoFillMatesBtn">按1号位智能配齐2+3号队友</button>
            <button class="btn" id="clearMatesBtn">仅留1号单人</button>
            <button class="btn" id="clearAllSlotsBtn">清空全队</button>
            <button class="btn" id="manualNewCharBtn">+ 新建自定义角色</button>
          </div>
        </div>
        <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);">
          <div class="muted" style="font-size:11px;margin-bottom:5px;">一键套用 2+3 号位「万能双拐底盘」（保留当前1号位主C，若1号位为空自动填入代表主C）：</div>
          <div class="pill-bar">
            ${UNIVERSAL_SHELLS.map(sh => `<button class="pill" data-apply-shell="${escHtml(sh.id)}" title="${escHtml(sh.hint)}">${escHtml(sh.label)}</button>`).join("")}
          </div>
        </div>
      </div>

      <div class="row" style="gap:8px;margin-bottom:8px;">
        <input type="text" id="manualSearchInput" value="${escHtml(appStore.state.manualSearch)}" placeholder="搜索代理人姓名 / 阵营 / 职业..." style="max-width:240px;">
        <div class="pill-bar">
          <button class="pill ${appStore.state.manualRoleFilter === "ALL" ? "active" : ""}" data-mrf="ALL">全职业</button>
          ${ALL_SPECIALTIES.map(x => `<button class="pill ${appStore.state.manualRoleFilter === x.wt ? "active" : ""}" data-mrf="${x.wt}">${x.zh}</button>`).join("")}
        </div>
        <div class="pill-bar">
          <button class="pill ${appStore.state.manualElemFilter === "ALL" ? "active" : ""}" data-mef="ALL">全属性</button>
          ${ALL_ELEMENTS.map(x => `<button class="pill ${appStore.state.manualElemFilter === x.eb ? "active" : ""}" data-mef="${x.eb}">${x.zh}</button>`).join("")}
        </div>
      </div>

      <div class="roster-grid" id="manualRosterGrid">
        ${chars.map(c => {
          const inTeamIdx = appStore.state.slots.findIndex(s => s?.cid === c.id);
          const isMod = !!customDB.chars[c.id];
          const sm = buildRosterSearchMeta(c, curLang);
          return `
            <button class="roster-chip ${activeCids.has(c.id) ? "in-team" : ""}" data-pick-roster="${escHtml(c.id)}"
                    data-role="${escHtml(c.wt)}" data-elem="${escHtml(c.eb)}"
                    data-name="${escHtml(sm.name)}"
                    data-search="${escHtml(sm.search)}">
              ${renderAgentAvatar(c.id, c.n, c.eb, "av-sm")}
              <span class="roster-name"><span class="roster-rank rank-${c.r}" data-no-i18n>${c.r}</span> ${escHtml(c.n)}</span>
              <span class="roster-meta">${c.e}·${c.p}</span>
              ${inTeamIdx >= 0 ? `<span class="badge b-ok">${inTeamIdx + 1}号</span>` : (isMod ? `<span class="badge b-warn">改</span>` : "")}
            </button>
          `;
        }).join("")}
      </div>
    `;
  } else if (appStore.state.pickerTab === "finder") {
    const ownedSet = new Set(appStore.state.ownedChars || []);
    const vaultAgentCount = Object.keys(enkaVault.agents).length;
    const syncedMap = appStore.state.finderUseVault && vaultAgentCount > 0 ? getVaultSyncedSlotsMap() : undefined;

    const nextKey = JSON.stringify({
      anchor: appStore.state.finderAnchor,
      owned: [...ownedSet].sort(),
      reqAA: appStore.state.finderReqAA,
      f2p: appStore.state.finderF2PWep,
      useVault: Boolean(syncedMap),
      vaultCount: vaultAgentCount,
      gold: appStore.state.finderMaxGold,
      metric: appStore.state.env.metricMode,
      stage: appStore.state.env.stageId,
      res: appStore.state.env.elemResMap
    });

    if (nextKey !== finderCacheKey && !finderLoading) {
      finderCacheKey = nextKey;
      finderLoading = true;
      const mySeq = ++finderSeq;
      const anchorArg = appStore.state.finderAnchor === "ANY" ? "" : appStore.state.finderAnchor;
      const opts = {
        requireAllAA: appStore.state.finderReqAA,
        useF2PWeps: appStore.state.finderF2PWep,
        maxSGold: appStore.state.finderMaxGold,
        limit: 10,
        syncedSlotsByCid: syncedMap
      };
      const refreshFinderDone = () => {
        if (appStore.state.pickerTab !== "finder") return;
        const secWrap = document.getElementById("sec01Body");
        if (!secWrap) return;
        const lang: LangCode = appStore.state.lang || "zh";
        const gridEl = document.getElementById("finderResultsGrid");
        const statusEl = document.getElementById("finderStatusBadge");
        // Update only the status badge and results grid in place so an open
        // anchor picker, active IME composition, or expanded Box checklist is
        // never disrupted when the background Worker resolves.
        if (gridEl) {
          runWithPreservedScroll(
            () => {
              (secWrap as any)._foundCache = finderCachedTeams;
              if (statusEl) {
                statusEl.textContent = finderLoading ? "Worker 后台搜队中..." : `Worker 耗时 ${finderElapsedMs} ms`;
                if (lang !== "zh") localizeDOM(statusEl, lang);
              }
              gridEl.innerHTML = renderFinderResultsHtml(finderCachedTeams, finderLoading);
              if (lang !== "zh") localizeDOM(gridEl, lang);
              bindFinderLoadCards(gridEl, secWrap);
            },
            { lockEls: [secWrap] }
          );
          return;
        }
        if (imeComposing) {
          imeDeferredPickerRerender = refreshFinderDone;
          return;
        }
        runWithPreservedScroll(
          () => {
            renderSection01Picker();
            localizeDOM(secWrap, lang);
          },
          { lockEls: [secWrap] }
        );
      };
      runWorkerFindViableTeams(anchorArg, [...ownedSet], appStore.state.env, opts)
        .then(({ result, elapsedMs }) => {
          if (mySeq !== finderSeq) return;
          finderCachedTeams = result;
          finderElapsedMs = elapsedMs;
          finderLoading = false;
          refreshFinderDone();
        })
        .catch((err: any) => {
          if (mySeq !== finderSeq || err instanceof WorkerCancelledError) return;
          showStudioToast(`搜队后台线程已切换主线程 (${err?.message || "fallback"})`, { tone: "warn", durationMs: 2400 });
          const t0 = performance.now();
          finderCachedTeams = findViableTeams(
            anchorArg || null,
            ownedSet,
            appStore.state.env,
            CHAR_MAP,
            SC_WEPS,
            opts
          );
          finderElapsedMs = Number((performance.now() - t0).toFixed(1));
          finderLoading = false;
          refreshFinderDone();
        });
    }

    const found = finderCachedTeams;

    // Anchor picker: the native <select> was replaced with a searchable,
    // filterable list (same UX as the manual roster in the previous tab).
    const anchorChar = appStore.state.finderAnchor !== "ANY" ? CHAR_MAP[appStore.state.finderAnchor] : undefined;
    const anchorLabel = anchorChar ? `[${anchorChar.r}·${anchorChar.p}] ${anchorChar.n}` : "不限主C · 全局搜最强队";
    const pickOpen = finderPickOpen;
    const pickSearch = appStore.state.finderSearch || "";
    const pickRole = appStore.state.finderRoleFilter || "ALL";
    const pickElem = appStore.state.finderElemFilter || "ALL";

    inner = `
      <div class="subbox" style="margin-bottom:10px;">
        <div class="row" style="gap:10px;justify-content:space-between;">
          <div class="row" style="gap:8px;">
            <span style="font-size:12px;font-weight:700;">指定核心角色:</span>
            <div class="anchor-picker ${pickOpen ? "open" : ""}" id="finderAnchorPicker">
              <button type="button" class="anchor-trigger" id="finderAnchorBtn"
                      aria-haspopup="listbox" aria-expanded="${pickOpen}" title="指定核心角色">
                ${anchorChar ? renderAgentAvatar(anchorChar.id, anchorChar.n, anchorChar.eb, "av-2xs") : `<span class="anchor-trigger-tag">核心</span>`}
                <span class="anchor-trigger-label">${escHtml(anchorLabel)}</span>
                <span class="anchor-trigger-caret" aria-hidden="true">▾</span>
              </button>
              <div class="anchor-panel" id="finderAnchorPanel">
                <div class="anchor-panel-search">
                  <input type="text" id="finderPickSearch" value="${escHtml(pickSearch)}"
                         placeholder="搜索姓名 / 阵营 / 职业…" autocomplete="off">
                  <button type="button" class="pill ${appStore.state.finderAnchor === "ANY" ? "active" : ""}" data-pick-anchor="ANY">不限主C</button>
                </div>
                <div class="pill-bar">
                  <button type="button" class="pill ${pickRole === "ALL" ? "active" : ""}" data-anchor-role="ALL">全职业</button>
                  ${ALL_SPECIALTIES.map(x => `<button type="button" class="pill ${pickRole === x.wt ? "active" : ""}" data-anchor-role="${escHtml(x.wt)}">${escHtml(x.zh)}</button>`).join("")}
                </div>
                <div class="pill-bar">
                  <button type="button" class="pill ${pickElem === "ALL" ? "active" : ""}" data-anchor-elem="ALL">全属性</button>
                  ${ALL_ELEMENTS.map(x => `<button type="button" class="pill ${pickElem === x.eb ? "active" : ""}" data-anchor-elem="${escHtml(x.eb)}">${escHtml(x.zh)}</button>`).join("")}
                </div>
                <div class="anchor-list" id="finderAnchorList" role="listbox" aria-label="核心角色列表">
                  ${SC_CHARS.map(c => {
                    const sm = buildRosterSearchMeta(c, curLang);
                    return `
                      <button type="button" class="anchor-opt ${appStore.state.finderAnchor === c.id ? "active" : ""}"
                              data-pick-anchor="${escHtml(c.id)}" role="option" aria-selected="${appStore.state.finderAnchor === c.id}"
                              data-role="${escHtml(c.wt)}" data-elem="${escHtml(c.eb)}"
                              data-name="${escHtml(sm.name)}"
                              data-search="${escHtml(sm.search)}">
                        ${renderAgentAvatar(c.id, c.n, c.eb, "av-2xs")}
                        <span class="anchor-opt-name"><span class="roster-rank rank-${c.r}" data-no-i18n>${c.r}</span> ${escHtml(c.n)}</span>
                        <span class="anchor-opt-meta">${escHtml(c.e)}·${escHtml(c.p)}</span>
                      </button>`;
                  }).join("")}
                  <div class="muted anchor-empty" id="finderAnchorEmpty" hidden>没有匹配的角色，试试清空搜索或切换筛选。</div>
                </div>
                <div class="anchor-panel-foot">
                  <span class="muted" id="finderAnchorCount">共 ${SC_CHARS.length} / ${SC_CHARS.length} 名</span>
                  <button type="button" class="btn" id="finderPickClose">关闭</button>
                </div>
              </div>
            </div>
            <label style="font-size:12px;">限定金预算上限:
              <select id="finderGoldSel" style="width:120px;margin-left:4px;">
                ${[[2, "平民 <=2金"], [4, "主流 <=4金"], [6, "毕业 <=6金"], [99, "不限金数"]].map(([v, t]) => `<option value="${v}" ${appStore.state.finderMaxGold === v ? "selected" : ""}>${t}</option>`).join("")}
              </select>
            </label>
            <label class="chk-pill"><input type="checkbox" id="finderReqAAChk" ${appStore.state.finderReqAA ? "checked" : ""}> 必须3人全亮额外能力</label>
            <label class="chk-pill"><input type="checkbox" id="finderF2PWepChk" ${appStore.state.finderF2PWep ? "checked" : ""}> 全员改用A级满精平替音擎</label>
            <label class="chk-pill" title="开启后，若练度柜中有该角色，将直接按你真实的影画、音擎与 6 张驱动盘词条计算编队伤害">
              <input type="checkbox" id="finderUseVaultChk" ${appStore.state.finderUseVault ? "checked" : ""}>
              套用练度柜真实面板 (${vaultAgentCount}人)
            </label>
          </div>
          <div class="row" style="gap:6px;">
            <span class="badge b-info mono" id="finderStatusBadge">${finderLoading ? "Worker 后台搜队中..." : `Worker 耗时 ${finderElapsedMs} ms`}</span>
            ${vaultAgentCount >= 3 ? `<button class="btn" id="boxVaultOnlyBtn">仅选练度柜角色</button>` : ""}
            <button class="btn" id="boxAllBtn">Box全选</button>
            <button class="btn" id="boxF2PBtn">仅A级+常驻S+佩佩</button>
          </div>
        </div>
        <details style="margin-top:8px;">
          <summary style="cursor:pointer;font-size:12px;color:var(--muted-foreground);">展开勾选我拥有的代理人 Box (已选 ${ownedSet.size} / ${SC_CHARS.length})</summary>
          <div class="row" style="gap:8px;margin-top:8px;">
            <input type="text" id="boxOwnedSearch" placeholder="搜索我拥有的角色（姓名 / 阵营 / 职业 / 属性）..." autocomplete="off" style="max-width:280px;">
          </div>
          <div class="roster-grid" id="boxOwnedGrid" style="margin-top:8px;">
            ${SC_CHARS.map(c => {
              const sm = buildRosterSearchMeta(c, curLang);
              return `
              <button class="roster-chip ${ownedSet.has(c.id) ? "in-team" : ""}" data-toggle-owned="${escHtml(c.id)}"
                      data-role="${escHtml(c.wt)}" data-elem="${escHtml(c.eb)}"
                      data-name="${escHtml(sm.name)}" data-search="${escHtml(sm.search)}">
                ${renderAgentAvatar(c.id, c.n, c.eb, "av-sm")}
                <span class="roster-name">${ownedSet.has(c.id) ? "✓" : "○"} ${escHtml(c.n)}${enkaVault.agents[c.id] ? " · 实盘" : ""}</span>
              </button>
            `;
            }).join("")}
          </div>
        </details>
      </div>

      <div class="preset-grid" id="finderResultsGrid">
        ${renderFinderResultsHtml(found, finderLoading)}
      </div>
    `;
    (wrap as any)._foundCache = found;
  }

  wrap.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
      <div class="ws-tabs" role="tablist" aria-label="选人台视图" style="margin-bottom:0;">
        ${tabs.map(t => `<button type="button" role="tab" aria-selected="${appStore.state.pickerTab === t.id}" class="tab-btn ${appStore.state.pickerTab === t.id ? "active" : ""}" data-ptab="${t.id}">${escHtml(t.label)}</button>`).join("")}
      </div>
      <button type="button" class="btn btn-xs btn-ghost" id="pickerJumpWikiBtn">新手术语 &amp; 四大体系百科 →</button>
    </div>
    ${inner}
  `;

  const rerenderPickerStable = (anchorEl?: HTMLElement | null, anchorSelector?: string) => {
    // Rebuilding the DOM while an IME composition is active destroys the input
    // element and aborts the composition, so defer until the text is committed.
    if (imeComposing) {
      imeDeferredPickerRerender = () => rerenderPickerStable(anchorEl, anchorSelector);
      return;
    }
    runWithPreservedScroll(
      () => {
        renderSection01Picker();
        if (appStore.state.lang !== "zh") {
          localizeDOM(wrap, appStore.state.lang || "zh");
        }
      },
      { anchorEl, anchorSelector, lockEls: [wrap] }
    );
  };

  if (!imeGuardBound && typeof document !== "undefined") {
    imeGuardBound = true;
    const flushDeferredImeRerender = () => {
      imeComposing = false;
      const fn = imeDeferredPickerRerender;
      imeDeferredPickerRerender = null;
      // Defer one tick: per-input composition handlers must update the stored
      // query first, otherwise the rerender would use the pre-commit text.
      if (fn) setTimeout(fn, 0);
    };
    document.addEventListener("compositionstart", () => { imeComposing = true; }, true);
    document.addEventListener("compositionend", flushDeferredImeRerender, true);
    document.addEventListener("compositioncancel", flushDeferredImeRerender, true);
  }

  wrap.querySelector("#pickerJumpWikiBtn")?.addEventListener("click", () => {
    setWikiTab("glossary");
    switchStudioView("wiki");
  });

  wrap.querySelectorAll<any>("[data-ptab]").forEach(btn => {
    btn.addEventListener("click", () => {
      finderPickOpen = false;
      appStore.state.pickerTab = btn.dataset.ptab;
      rerenderPickerStable(btn, `[data-ptab="${btn.dataset.ptab}"]`);
    });
  });

  wrap.querySelectorAll<any>("[data-pcat]").forEach(btn => {
    btn.addEventListener("click", () => {
      appStore.state.presetCat = btn.dataset.pcat;
      rerenderPickerStable(btn, "#sec01Body");
    });
  });

  document.getElementById("quickSavePresetBtn")?.addEventListener("click", () => {
    openCustomWorkshop("presets");
  });

  wrap.querySelectorAll<HTMLElement>("[data-apply-preset]").forEach(card => {
    const activate = () => {
      const p = PRESET_TEAMS.find(x => x.id === card.dataset.applyPreset);
      if (p) {
        applyPresetTeam(p);
        showUndoableToast(`✓ 已上阵配队：${p.name}`);
      }
    };
    card.addEventListener("click", activate);
    bindCardKeyboardActivation(card, activate);
  });

  wrap.querySelectorAll<any>("[data-target-slot]").forEach(btn => {
    btn.addEventListener("click", () => {
      appStore.state.manualTargetSlot = Number(btn.dataset.targetSlot);
      rerenderPickerStable(btn, `[data-target-slot="${btn.dataset.targetSlot}"]`);
    });
  });

  const regenTimelineRespectDirty = () => {
    if (appStore.state.timelineDirty) {
      appStore.state.timelineStale = true;
      ensureTimelineInitialized(false);
    } else {
      ensureTimelineInitialized(true);
    }
  };

  document.getElementById("autoFillMatesBtn")?.addEventListener("click", () => {
    const c0 = appStore.state.slots[0]?.cid;
    if (!c0 || !CHAR_MAP[c0]) return;
    const best = findViableTeams(c0, null, appStore.state.env, CHAR_MAP, SC_WEPS, { requireAllAA: false, limit: 1 });
    if (best.length > 0) {
      pushUndoSnapshot("智能配齐2+3号队友");
      appStore.state.slots = best[0].slots.map(s => makeDefaultSlot(s.cid, s.m, s.wid, s.ref, s.fourPc));
      regenTimelineRespectDirty();
      refreshAllUI();
      showUndoableToast("✓ 已按 1号位智能配齐队友");
    }
  });

  document.getElementById("clearMatesBtn")?.addEventListener("click", () => {
    pushUndoSnapshot("仅留1号单人");
    appStore.state.slots[1] = null;
    appStore.state.slots[2] = null;
    regenTimelineRespectDirty();
    refreshAllUI();
    showUndoableToast("已清空 2/3号位，仅留 1号位单人", "info");
  });

  document.getElementById("clearAllSlotsBtn")?.addEventListener("click", () => {
    pushUndoSnapshot("清空全队");
    appStore.state.slots = [null, null, null];
    regenTimelineRespectDirty();
    refreshAllUI();
    showUndoableToast("已清空全部 3 个队伍槽位", "info");
  });

  document.getElementById("manualNewCharBtn")?.addEventListener("click", () => {
    openCustomWorkshop("chars");
  });

  wrap.querySelectorAll<any>("[data-apply-shell]").forEach(btn => {
    btn.addEventListener("click", () => {
      const sh = UNIVERSAL_SHELLS.find(x => x.id === btn.dataset.applyShell);
      if (!sh) return;
      pushUndoSnapshot(`套用双拐底盘：${sh.label}`);
      if (!appStore.state.slots[0]?.cid || !CHAR_MAP[appStore.state.slots[0].cid]) {
        appStore.state.slots[0] = makeDefaultSlot(sh.defCarry);
      }
      appStore.state.slots[1] = makeDefaultSlot(sh.pair[0][0], sh.pair[0][1], sh.pair[0][2], sh.pair[0][3], sh.pair[0][4]);
      appStore.state.slots[2] = makeDefaultSlot(sh.pair[1][0], sh.pair[1][1], sh.pair[1][2], sh.pair[1][3], sh.pair[1][4]);
      regenTimelineRespectDirty();
      refreshAllUI();
      showUndoableToast(`✓ 已套用双拐底盘：${sh.label}`);
    });
  });

  const manualGrid = document.getElementById("manualRosterGrid");
  const applyManualFilter = () => {
    filterRosterNodes(
      manualGrid,
      ".roster-chip",
      appStore.state.manualSearch || "",
      appStore.state.manualRoleFilter || "ALL",
      appStore.state.manualElemFilter || "ALL"
    );
  };
  applyManualFilter();

  const mSearch = document.getElementById("manualSearchInput");
  if (mSearch) {
    // Filter in place: rebuilding the <input> per keystroke would abort IME composition.
    mSearch.addEventListener("input", (e: any) => {
      appStore.state.manualSearch = e.target.value;
      if (e.isComposing || imeComposing) return;
      applyManualFilter();
    });
    mSearch.addEventListener("compositionend", (e: any) => {
      appStore.state.manualSearch = e.target.value;
      applyManualFilter();
    });
  }

  wrap.querySelectorAll<any>("[data-mrf]").forEach(b => b.addEventListener("click", () => {
    appStore.state.manualRoleFilter = b.dataset.mrf;
    wrap.querySelectorAll<any>("[data-mrf]").forEach(x => x.classList.toggle("active", x === b));
    applyManualFilter();
  }));
  wrap.querySelectorAll<any>("[data-mef]").forEach(b => b.addEventListener("click", () => {
    appStore.state.manualElemFilter = b.dataset.mef;
    wrap.querySelectorAll<any>("[data-mef]").forEach(x => x.classList.toggle("active", x === b));
    applyManualFilter();
  }));

  wrap.querySelectorAll<any>("[data-pick-roster]").forEach(btn => {
    btn.addEventListener("click", () => {
      const cid = btn.dataset.pickRoster;
      const tSlot = appStore.state.manualTargetSlot;
      if (tSlot < 2 && !appStore.state.slots[tSlot + 1]) appStore.state.manualTargetSlot = tSlot + 1;
      runWithPreservedScroll(
        () => assignCharacterToSlot(tSlot, cid),
        { anchorEl: btn, anchorSelector: `[data-pick-roster="${cid}"]`, lockEls: [wrap] }
      );
    });
  });

  const rerunFinder = (anchorEl?: HTMLElement | null, anchorSelector = "#sec01Body") => {
    finderLoading = false;
    rerenderPickerStable(anchorEl, anchorSelector);
  };

  const setAnchorPickerOpen = (open: boolean, restoreBtnFocus = false) => {
    finderPickOpen = open;
    const picker = document.getElementById("finderAnchorPicker");
    const btn = document.getElementById("finderAnchorBtn") as HTMLButtonElement | null;
    picker?.classList.toggle("open", open);
    btn?.setAttribute("aria-expanded", String(open));
    if (open) {
      const si = document.getElementById("finderPickSearch") as HTMLInputElement | null;
      si?.focus({ preventScroll: true });
    } else if (restoreBtnFocus) {
      btn?.focus({ preventScroll: true });
    }
  };

  const finderAnchorBtn = document.getElementById("finderAnchorBtn");
  finderAnchorBtn?.addEventListener("click", () => {
    setAnchorPickerOpen(!finderPickOpen);
  });

  const anchorListEl = document.getElementById("finderAnchorList");
  const anchorCountEl = document.getElementById("finderAnchorCount");
  const anchorEmptyEl = document.getElementById("finderAnchorEmpty");

  // Filtering happens in the DOM instead of re-rendering the section: rebuilding
  // the <input> on every keystroke aborts IME composition, which makes Chinese /
  // Japanese input impossible.
  const applyAnchorFilter = () => {
    if (!anchorListEl) return;
    const shown = filterRosterNodes(
      anchorListEl,
      ".anchor-opt",
      appStore.state.finderSearch || "",
      appStore.state.finderRoleFilter || "ALL",
      appStore.state.finderElemFilter || "ALL"
    );
    if (anchorCountEl) {
      anchorCountEl.textContent = `共 ${shown} / ${SC_CHARS.length} 名`;
      const lang: LangCode = appStore.state.lang || "zh";
      if (lang !== "zh") localizeDOM(anchorCountEl, lang);
    }
    if (anchorEmptyEl) anchorEmptyEl.hidden = shown > 0;
  };
  applyAnchorFilter();

  const finderPickSearchEl = document.getElementById("finderPickSearch") as HTMLInputElement | null;
  if (finderPickSearchEl) {
    finderPickSearchEl.addEventListener("input", (e: any) => {
      appStore.state.finderSearch = e.target.value;
      if (e.isComposing || imeComposing) return;
      applyAnchorFilter();
    });
    finderPickSearchEl.addEventListener("compositionend", (e: any) => {
      appStore.state.finderSearch = e.target.value;
      applyAnchorFilter();
    });
  }

  wrap.querySelectorAll<any>("[data-anchor-role]").forEach(b => b.addEventListener("click", () => {
    appStore.state.finderRoleFilter = b.dataset.anchorRole;
    wrap.querySelectorAll<any>("[data-anchor-role]").forEach(x => x.classList.toggle("active", x === b));
    applyAnchorFilter();
  }));
  wrap.querySelectorAll<any>("[data-anchor-elem]").forEach(b => b.addEventListener("click", () => {
    appStore.state.finderElemFilter = b.dataset.anchorElem;
    wrap.querySelectorAll<any>("[data-anchor-elem]").forEach(x => x.classList.toggle("active", x === b));
    applyAnchorFilter();
  }));
  wrap.querySelectorAll<any>("[data-pick-anchor]").forEach(b => b.addEventListener("click", () => {
    appStore.state.finderAnchor = b.dataset.pickAnchor;
    finderPickOpen = false;
    saveWorkspaceToStorage();
    rerunFinder(finderAnchorBtn, "#finderAnchorBtn");
  }));
  document.getElementById("finderPickClose")?.addEventListener("click", () => {
    setAnchorPickerOpen(false, true);
  });

  // Close the picker on outside click or Escape anywhere while open (bound once per session).
  if (!finderAnchorOutsideBound && typeof document !== "undefined") {
    finderAnchorOutsideBound = true;
    document.addEventListener("pointerdown", (ev: any) => {
      if (!finderPickOpen) return;
      const picker = document.getElementById("finderAnchorPicker");
      if (!picker || picker.contains(ev.target)) return;
      finderPickOpen = false;
      picker.classList.remove("open");
      document.getElementById("finderAnchorBtn")?.setAttribute("aria-expanded", "false");
    }, true);
    document.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (!finderPickOpen || ev.key !== "Escape" || imeComposing || ev.isComposing) return;
      const picker = document.getElementById("finderAnchorPicker");
      if (!picker) {
        finderPickOpen = false;
        return;
      }
      ev.preventDefault();
      finderPickOpen = false;
      picker.classList.remove("open");
      const btn = document.getElementById("finderAnchorBtn") as HTMLButtonElement | null;
      btn?.setAttribute("aria-expanded", "false");
      btn?.focus({ preventScroll: true });
    });
  }
  document.getElementById("finderGoldSel")?.addEventListener("change", (e: any) => { appStore.state.finderMaxGold = Number(e.target.value); rerunFinder(e.target); });
  document.getElementById("finderReqAAChk")?.addEventListener("change", (e: any) => { appStore.state.finderReqAA = e.target.checked; rerunFinder(e.target); });
  document.getElementById("finderF2PWepChk")?.addEventListener("change", (e: any) => { appStore.state.finderF2PWep = e.target.checked; rerunFinder(e.target); });
  document.getElementById("finderUseVaultChk")?.addEventListener("change", (e: any) => { appStore.state.finderUseVault = e.target.checked; rerunFinder(e.target); });

  document.getElementById("boxVaultOnlyBtn")?.addEventListener("click", (e: any) => {
    const cids = Object.keys(enkaVault.agents);
    if (cids.length > 0) {
      pushUndoSnapshot("我的Box：仅选练度柜角色");
      appStore.state.ownedChars = cids;
      rerunFinder(e.currentTarget);
    }
  });
  document.getElementById("boxAllBtn")?.addEventListener("click", (e: any) => {
    pushUndoSnapshot("我的Box：全选所有代理人");
    appStore.state.ownedChars = SC_CHARS.map(c => c.id);
    rerunFinder(e.currentTarget);
  });
  document.getElementById("boxF2PBtn")?.addEventListener("click", (e: any) => {
    pushUndoSnapshot("我的Box：仅选免费/常驻角色");
    appStore.state.ownedChars = SC_CHARS.filter(c => c.r === "A" || c.isFreeS).map(c => c.id);
    rerunFinder(e.currentTarget);
  });
  const boxOwnedSearchEl = document.getElementById("boxOwnedSearch") as HTMLInputElement | null;
  const boxOwnedGridEl = document.getElementById("boxOwnedGrid");
  if (boxOwnedSearchEl && boxOwnedGridEl) {
    let boxIme = false;
    const applyBoxFilter = () => {
      filterRosterNodes(boxOwnedGridEl, ".roster-chip", boxOwnedSearchEl.value, "ALL", "ALL");
    };
    boxOwnedSearchEl.addEventListener("compositionstart", () => { boxIme = true; });
    boxOwnedSearchEl.addEventListener("compositionend", () => { boxIme = false; applyBoxFilter(); });
    boxOwnedSearchEl.addEventListener("input", (e: any) => {
      if (boxIme || e.isComposing) return;
      applyBoxFilter();
    });
  }
  wrap.querySelectorAll<any>("[data-toggle-owned]").forEach(btn => {
    btn.addEventListener("click", () => {
      const cid = btn.dataset.toggleOwned;
      const set = new Set(appStore.state.ownedChars);
      if (set.has(cid)) set.delete(cid); else set.add(cid);
      appStore.state.ownedChars = [...set];
      rerunFinder(btn);
    });
  });
  bindFinderLoadCards(wrap, wrap);
}

// ============================================================================
// Section 02: Core KPIs, Diagnostics & Threshold / Multiplier Inspector
// ============================================================================
function renderDiagRadarPillsHtml(bdCur: any, sim: any): string {
  const anomHtml = (() => {
    const at = bdCur.anomTelemetry;
    const actx = sim.ctx?.anomCtx;
    const windCtx = actx?.windContext;
    if (
      !at &&
      !(
        actx &&
        (actx.frostbiteUptime > 0.02 ||
          actx.flinchUptime > 0.02 ||
          actx.icefireUptime > 0.02 ||
          (windCtx?.active && (bdCur.directDmgMult || 1) > 1.001))
      )
    ) {
      return "";
    }
    const pills: string[] = [];
    if (at) {
      pills.push(
        `<span class="mpill">异常底倍率(${escHtml(at.barZh)}): <strong>${at.realizedAnomMvPct}%</strong>${
          at.overwriteLossPct > 1.5 ? ` <span class="txt-warn">(覆盖折损-${at.overwriteLossPct.toFixed(0)}%)</span>` : ""
        }</span>`
      );
      if (at.reactionKind === "vortex" && at.vortexMvPct) {
        pills.push(
          `<span class="mpill">风化涡流底色(${escHtml(at.vortexUnderlayZh || at.underlayBarZh)}): <strong>${at.vortexMvPct}%</strong>${
            at.vortexInheritsJaneCrit ? ` <span class="txt-ok">(继承简强击暴击)</span>` : ""
          }</span>`
        );
      } else if (sim.ctx?.canDisorder && at.reactionKind === "disorder") {
        pills.push(
          `<span class="mpill">紊乱底色(${escHtml(at.underlayBarZh)} 剩${at.effRemSec}s): <strong>${at.disorderMvPct}%</strong>${
            at.icdClampMult < 0.99 ? ` <span class="txt-warn">(3sCD×${at.icdClampMult.toFixed(2)})</span>` : ""
          }</span>`
        );
      }
      if (at.abloomUnderlayZh) {
        pills.push(
          `<span class="mpill">异放底色(${escHtml(at.abloomUnderlayZh)}${at.abloomSourceName ? `·${escHtml(at.abloomSourceName)}` : ""}): <strong>×${(at.abloomScaleMult ?? 1).toFixed(2)}</strong>${
            at.abloomInheritsJaneCrit ? ` <span class="txt-ok">(继承简强击暴击)</span>` : ""
          }</span>`
        );
      }
      pills.push(
        `<span class="mpill">积蓄快照纯度: <strong class="${at.dilutionMult < 0.96 ? "txt-warn" : ""}">${(at.snapshotPurity * 100).toFixed(0)}%</strong>${
          at.dilutionMult < 0.985 ? ` (染色×${at.dilutionMult.toFixed(3)})` : ""
        }</span>`
      );
    }
    if (windCtx?.active && (bdCur.directDmgMult || 1) > 1.001) {
      pills.push(
        `<span class="mpill">风化·污染直伤区: <strong class="txt-ok">×${Number(bdCur.directDmgMult).toFixed(3)}</strong> (+${((Number(bdCur.directDmgMult) - 1) * 100).toFixed(1)}% 独立直伤)</span>`
      );
    }
    if (actx?.frostbiteUptime > 0.02) {
      pills.push(`<span class="mpill">霜寒(+10%暴伤): <strong>${(actx.frostbiteUptime * 100).toFixed(0)}%</strong></span>`);
    }
    if (actx?.flinchUptime > 0.02) {
      pills.push(`<span class="mpill">畏缩(+7.5%失衡): <strong>${(actx.flinchUptime * 100).toFixed(0)}%</strong></span>`);
    }
    if (actx?.icefireUptime > 0.02) {
      pills.push(`<span class="mpill">冰焰(+20%积蓄): <strong>${(actx.icefireUptime * 100).toFixed(0)}%</strong></span>`);
    }
    return `<div class="mult-pills" style="margin-top:6px;">${pills.join("")}</div>`;
  })();

  const settlementHtml = (() => {
    const st = bdCur.settlementTelemetry;
    if (!st) return "";
    const pills: string[] = [];
    if (st.kind === "jinmie") {
      const sp = bdCur.subParts || {};
      const tot = Math.max(1, (sp.sharp || 0) + (sp.maim || 0) + (sp.jinmie || 0));
      const jinPct = ((sp.jinmie || 0) / tot) * 100;
      pills.push(`<span class="mpill">挽昼烬灭扣血占比: <strong>${jinPct.toFixed(1)}%</strong></span>`);
      pills.push(
        `<span class="mpill">烬痕录伤率: <strong>核心${Math.round(st.coreRecordRate * 100)}% / 全队毁伤${Math.round(st.maimRecordRate * 100)}%</strong>${
          st.jinhenMult > 1.01 ? ` (M2×${st.jinhenMult.toFixed(2)})` : ""
        }${st.m6DetonationMult > 1.01 ? ` (M6大招后追加80%)` : ""}</span>`
      );
      if (st.genesisFlare) {
        pills.push(
          `<span class="mpill">燎源·虚狩火条: <strong>1000%瞬爆</strong> (独立条不稀释灼烧 · 20sCD残痕${st.genesisFlare.m1GashBuildupBonus > 0 ? "/M1+10%" : ""})</span>`
        );
      }
      if (st.teammateJinmieDmg > 0 && st.teammateJinmieSource) {
        pills.push(
          `<span class="mpill">跨人录伤(${escHtml(st.teammateJinmieSource)}毁伤): <strong class="txt-ok">+${fmtNum(st.teammateJinmieDmg)}</strong></span>`
        );
      }
    } else if (st.kind === "luminize") {
      pills.push(
        `<span class="mpill">流明耀化底色: <strong>${escHtml(st.underlaySourceName ? `${st.underlaySourceName}·` : "")}${escHtml(st.underlayBarZh || "队友折光")}</strong>${
          st.storedUnderlayAvgMvPct > 0 ? ` (底倍率${st.storedUnderlayAvgMvPct}%)` : ""
        }</span>`
      );
      pills.push(
        `<span class="mpill">折光增幅: <strong>×${Number(st.refringeMult || 1).toFixed(3)}</strong> · 蕾米精通倍率 <strong>×${Number(st.luminizeApMult || 1).toFixed(2)}</strong></span>`
      );
      const tags: string[] = [];
      if ((st.luminizeResIgn || 0) > 0.01) tags.push(`M1无视${Math.round(st.luminizeResIgn * 100)}%全抗(×${Number(st.luminizeResM || 1).toFixed(2)})`);
      if ((st.luminizeDefIgn || 0) > 0.01) tags.push(`M2无视${Math.round(st.luminizeDefIgn * 100)}%防`);
      if ((st.m4LuminizeMult || 1) > 1.01) tags.push(`M4独立×${Number(st.m4LuminizeMult).toFixed(2)}`);
      if (tags.length > 0) {
        pills.push(`<span class="mpill">耀化影画结算: <strong class="txt-ok">${escHtml(tags.join(" · "))}</strong></span>`);
      }
    } else if (st.kind === "vortex") {
      pills.push(
        `<span class="mpill">风化涡流结算: <strong>${st.vortexMvPct}%</strong> (${escHtml(st.underlaySourceName ? `${st.underlaySourceName}·` : "")}${escHtml(st.underlayBarZh || "异色异常")}${
          st.windbiteAvgMvPct > 0 ? ` 含风噬+${st.windbiteAvgMvPct}%` : ""
        })</span>`
      );
      pills.push(
        `<span class="mpill">涡流乘区: <strong>异常增伤+${Math.round((st.vortexTotalAnomZone || 0) * 100)}%</strong> (非紊乱)${
          (st.vortexResIgnore || 0) > 0.01 ? ` · <span class="txt-ok">M1无视${Math.round(st.vortexResIgnore * 100)}%全抗</span>` : ""
        }${st.vortexInheritsJaneCrit ? ` · <span class="txt-ok">简强击暴击</span>` : ""}</span>`
      );
    } else if (st.kind === "maim") {
      pills.push(`<span class="mpill">锋御核心痛击占比: <strong>${Math.round(st.maimShare * 100)}%</strong> (独立核心结算·不受技能Lv影响)</span>`);
      if (st.claretMaimMult > 1.01) {
        pills.push(`<span class="mpill">痛击影画放大: <strong>×${st.claretMaimMult.toFixed(2)}</strong></span>`);
      }
    } else if (st.kind === "totalize") {
      pills.push(`<span class="mpill">雨果决算剩余失衡: <strong>${Number(st.remSec).toFixed(1)}s</strong></span>`);
      pills.push(`<span class="mpill">决算动态倍率: <strong>+${st.mvPct}%</strong> (×${Number(st.scaleMult).toFixed(2)})</span>`);
      pills.push(
        `<span class="mpill">失衡返还: <strong>${st.dazeRefundPct}%</strong>${st.doubleTotalizeM2 ? " · M2大招+强E双决算" : ""}</span>`
      );
    } else if (st.kind === "shock_proc") {
      pills.push(
        `<span class="mpill">感电额外结算(45%): <strong>源:${escHtml(st.shockSourceName)} (AP ${st.shockAp})</strong> · 覆盖${Math.round(st.shockUptime * 100)}% · 暴击触发${Math.round(st.critTriggerRate * 100)}%</span>`
      );
    }
    return pills.length > 0 ? `<div class="mult-pills" style="margin-top:6px;">${pills.join("")}</div>` : "";
  })();

  return `
    <div class="mult-pills">
      <span class="mpill">基础${escHtml(bdCur.baseLabel)}: <strong>${fmtNum(bdCur.baseVal)}</strong></span>
      <span class="mpill">双暴/撕裂区: <strong>×${(bdCur.critM || 1).toFixed(3)}</strong> (${(bdCur.c_cr * 100).toFixed(1)}%/${(bdCur.c_cd * 100).toFixed(1)}%)</span>
      <span class="mpill">增伤区: <strong>×${(bdCur.dmgM || 1).toFixed(3)}</strong></span>
      <span class="mpill">防御区: <strong>×${(bdCur.defM || 1).toFixed(3)}</strong> (无视${(bdCur.shred * 100).toFixed(0)}%/穿${(bdCur.totalPen * 100).toFixed(0)}%)</span>
      <span class="mpill">抗性区: <strong>×${(bdCur.resM || 1).toFixed(3)}</strong></span>
      <span class="mpill">失衡易伤区: <strong>×${(bdCur.stunMult || 1).toFixed(3)}</strong></span>
    </div>
    ${anomHtml}
    ${settlementHtml}
  `;
}

function updateDiagInspectorInPlace(diagWrap: HTMLElement, sim: any, anchorEl?: HTMLElement | null) {
  const srCur = sim.slotResults.find((r: any) => r.slotIdx === diagInspectorSlotIdx) || sim.slotResults[0];
  if (!srCur) return;
  const bdCur = srCur.bd;
  const lang = appStore.state.lang || "zh";

  const titleEl = diagWrap.querySelector<HTMLElement>("#diagRadarTitle");
  const svgWrap = diagWrap.querySelector<HTMLElement>("#diagRadarSvgWrap");
  const pillsEl = diagWrap.querySelector<HTMLElement>("#diagRadarPills");
  const ledgerTitleEl = diagWrap.querySelector<HTMLElement>("#diagLedgerTitle");
  const ledgerBadgeEl = diagWrap.querySelector<HTMLElement>("#diagLedgerBadge");
  const ledgerBodyEl = diagWrap.querySelector<HTMLElement>("#diagLedgerBody");

  runWithPreservedScroll(
    () => {
      diagWrap.querySelectorAll<HTMLButtonElement>("[data-diag-slot]").forEach((b) => {
        b.classList.toggle("active", Number(b.dataset.diagSlot) === srCur.slotIdx);
      });

      if (titleEl) {
        titleEl.textContent = `${srCur.slotIdx + 1}号位【${srCur.ch.n}】六维乘区雷达透视 & 队友转模达标表`;
        localizeDOM(titleEl, lang);
      }
      if (svgWrap) {
        svgWrap.innerHTML = renderMultiplierRadarSvg(bdCur, srCur.ch);
      }
      if (pillsEl) {
        pillsEl.innerHTML = renderDiagRadarPillsHtml(bdCur, sim);
        localizeDOM(pillsEl, lang);
      }
      if (ledgerTitleEl) {
        ledgerTitleEl.textContent = `${srCur.slotIdx + 1}号位【${srCur.ch.n}】乘区来源明细账本 & 招式分类占比`;
        localizeDOM(ledgerTitleEl, lang);
      }
      if (ledgerBadgeEl) {
        ledgerBadgeEl.textContent = bdCur.formulaType || "";
        localizeDOM(ledgerBadgeEl, lang);
      }
      if (ledgerBodyEl) {
        ledgerBodyEl.innerHTML = renderMultiplierLedgerBodyHtml(srCur);
        localizeDOM(ledgerBodyEl, lang);
      }
    },
    { anchorEl, lockEls: [pillsEl, ledgerBodyEl] }
  );
}

function renderSection02KPIsAndDiag(sim) {
  const kpiWrap = document.getElementById("sec02KPIs");
  const diagWrap = document.getElementById("sec02Diag");
  if (!kpiWrap || !diagWrap) return;

  if (sim.activeCount === 0) {
    kpiWrap.innerHTML = `<div class="card" style="grid-column:1 / -1;text-align:center;padding:22px;">当前编队为空，请先在「1 配队配装」中选择一支队伍或上阵代理人。</div>`;
    diagWrap.innerHTML = "";
    return;
  }

  const sr0 = sim.slotResults[0];
  const bd0 = sr0.bd;
  const validSlotIdxs: number[] = sim.slotResults.map((r: any) => r.slotIdx);
  if (!validSlotIdxs.includes(diagInspectorSlotIdx)) {
    diagInspectorSlotIdx = validSlotIdxs[0];
  }
  const srCur = sim.slotResults.find((r: any) => r.slotIdx === diagInspectorSlotIdx) || sr0;
  const bdCur = srCur.bd;

  kpiWrap.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-head">
        <span>额外能力点亮与支援形态</span>
        <span class="badge ${sim.aaLitCount === sim.activeCount ? "b-ok" : "b-warn"}">${sim.aaLitCount} / ${sim.activeCount} 已点亮</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;margin-top:4px;font-size:12px;">
        ${sim.slotResults.map(r => `
          <div class="row" style="justify-content:space-between;">
            <span><strong>${escHtml(r.ch.n)}</strong> (${r.ch.defAssist ? "招架振刀" : "回避时停"})</span>
            <span class="${r.aa.active ? "txt-ok" : "txt-warn"}">${r.aa.active ? "[已点亮]" : "[未点亮]"} ${escHtml(r.aa.reason)}</span>
          </div>
        `).join("")}
      </div>
    </div>

    <div class="kpi-card">
      <div class="kpi-head">
        <span>1号位【${escHtml(sr0.ch.n)}】核心结算</span>
        <span class="badge">${escHtml(bd0.formulaType)}</span>
      </div>
      <div class="kpi-num mono" style="font-size:21px;">${fmtNum(sr0.rawDmg)} <small>(吃拐 ${sim.carryVsSolo.toFixed(2)}x)</small></div>
      <div class="kpi-sub">最优主词条: <strong>${escHtml(fmtDiscZh(sr0.bestDisc))}</strong></div>
      <div class="kpi-sub mono">失衡期覆盖: <strong>${(bd0.sShare * 100).toFixed(0)}%</strong> · 目标抗性: <strong>${(bd0.enemyElemRes * 100).toFixed(0)}%</strong></div>
    </div>
  `;

  // Threshold checks for active members
  const threshItems = [];
  sim.slotResults.forEach(r => {
    const cid = r.ch.id, st = r.st;
    if (cid === "1311") threshItems.push({ who: r.ch.n, name: "局外攻击转1200攻上限(需3429)", cur: Math.round(st.init_atk), target: 3429, ok: st.init_atk >= 3429 });
    if (cid === "1491") threshItems.push({ who: r.ch.n, name: "局外攻击转1050攻上限(需3500)", cur: Math.round(st.init_atk), target: 3500, ok: st.init_atk >= 3500 });
    if (cid === "1131") threshItems.push({ who: r.ch.n, name: "局外攻击转1000攻上限(需2500)", cur: Math.round(st.init_atk), target: 2500, ok: st.init_atk >= 2500 });
    if (cid === "1411") {
      threshItems.push({ who: r.ch.n, name: "局外攻击转1200攻上限(需3000)", cur: Math.round(st.init_atk), target: 3000, ok: st.init_atk >= 3000 });
      threshItems.push({ who: r.ch.n, name: "掌控转满20%异常伤(需200掌控)", cur: Math.round(st.init_am + st.eff.c_am_flat), target: 200, ok: (st.init_am + st.eff.c_am_flat) >= 200 });
    }
    if (cid === "1451") threshItems.push({ who: r.ch.n, name: "局外生命转满900贯穿力(需24000)", cur: Math.round(st.init_hp), target: 24000, ok: st.init_hp >= 24000 });
    if (cid === "1341") threshItems.push({ who: r.ch.n, name: "局外生命转满40%增伤(需27000)", cur: Math.round(st.init_hp), target: 27000, ok: st.init_hp >= 27000 });
    if (cid === "1661") threshItems.push({ who: r.ch.n, name: "局外生命转满1000固定防御(需26000)", cur: Math.round(st.init_hp), target: 26000, ok: st.init_hp >= 26000 });
    if (cid === "1651") threshItems.push({ who: r.ch.n, name: "局外回能转满+140掌控上限(需2.88回能)", cur: st.init_er.toFixed(2), target: "2.88", ok: st.init_er >= 2.875 });
    const slCfg = appStore.state.slots[r.slotIdx];
    const critReq = computeCritRollRequirement(r, slCfg, appStore.state.env);
    if (cid === "1601" || cid === "1611") {
      const crPct = Number(((r.bd?.c_cr || 0) * 100).toFixed(1));
      const outCrPct = Number(((st.outSheet?.cr ?? st.init_cr) * 100).toFixed(1));
      const needOutCrPct = critReq ? Number((critReq.targetOutCr * 100).toFixed(1)) : Math.max(0, Number((200 - (crPct - outCrPct)).toFixed(1)));
      const rollHint = critReq && !critReq.isPanelMode
        ? critReq.extraCdRolls > 0
          ? `需 ${critReq.cappedCrRolls}暴+${critReq.extraCdRolls}暴伤=${critReq.totalNeedRolls}词（纯暴${critReq.pureCrRolls}词）`
          : `需 ${critReq.pureCrRolls} 暴击词条`
        : "";
      threshItems.push({
        who: r.ch.n,
        name: `锋御满暴参考（局外需 ${needOutCrPct}% → 局内 200%${rollHint ? ` · ${rollHint}` : ""}）`,
        cur: `局外 ${outCrPct}% / 局内 ${crPct}%`,
        target: `局外 ${needOutCrPct}% / 局内 200%`,
        ok: crPct >= 180 && crPct <= 203
      });
    } else if (critReq && (r.ch.wt === "Attack" || r.ch.wt === "Rupture" || cid === "1091")) {
      const crPct = Number((critReq.curEvalCr * 100).toFixed(1));
      const outCrPct = Number((critReq.curOutCr * 100).toFixed(1));
      const needOutCrPct = Number((critReq.targetOutCr * 100).toFixed(1));
      const rollHint = critReq.isPanelMode
        ? (critReq.reached ? "已满暴" : `还差约 ${critReq.remRollsFromCur} 暴击词条`)
        : `需 ${critReq.pureCrRolls} 暴击词条`;
      threshItems.push({
        who: r.ch.n,
        name: `满暴参考（局外需 ${needOutCrPct}% → 局内 100% · ${rollHint}）`,
        cur: `局外 ${outCrPct}% / 局内 ${crPct}%`,
        target: `局外 ${needOutCrPct}% / 局内 100%`,
        ok: crPct >= 88 && crPct <= 103
      });
    }
    if (cid === "1391") threshItems.push({ who: r.ch.n, name: "局外攻击转满50%暴伤/+20潜能冲击(需3400)", cur: Math.round(st.init_atk), target: 3400, ok: st.init_atk >= 3400 });
    if (cid === "1161") {
      const cImp = Math.round((st.init_imp + st.eff.c_imp_flat) * (1 + 0.20 + st.eff.c_imp_pct));
      threshItems.push({ who: r.ch.n, name: "局内冲击转满75%冰火伤(需270冲击)", cur: cImp, target: 270, ok: cImp >= 270 });
    }
    if (r.fourPc === "山大王" && r.ch.wt === "Stun") {
      const crPct = Number(((st.init_cr + (r.ch.prof?.self_cr || 0) + st.eff.c_cr) * 100).toFixed(1));
      const needRollNote = critReq && !critReq.isPanelMode && critReq.targetCombatCr === 0.50 ? ` · 需${critReq.pureCrRolls}暴词条` : "";
      threshItems.push({ who: r.ch.n, name: `山大王4件套+30%暴伤阈值(需50%暴击${needRollNote})`, cur: crPct + "%", target: "50%", ok: crPct >= 50 });
    }
    if (r.fourPc === "赤翼" && r.ch.wt === "Stun") {
      const crPct = Number(((st.init_cr + (r.ch.prof?.self_cr || 0) + st.eff.c_cr) * 100).toFixed(1));
      const needRollNote = critReq && !critReq.isPanelMode && critReq.targetCombatCr === 0.50 ? ` · 需${critReq.pureCrRolls}暴词条` : "";
      threshItems.push({ who: r.ch.n, name: `赤翼夜曲4件套全队+8%锐化伤阈值(需50%暴击${needRollNote})`, cur: crPct + "%", target: "50%", ok: crPct >= 50 });
    }
  });

  const dilResult = computeCurrentDilutionAnalysis(sim);

  diagWrap.innerHTML = `
    ${sim.notes.length === 0 ? `
      <div class="diag-pass">
        <span class="diag-pass-ico" data-no-i18n>✓</span>
        <span>[健康通过] 当前三人套装无同名光环撞车、无跨职业音擎失效、无暴击溢出、无合轴断招与支援点透支。</span>
      </div>
    ` : ""}
    <div class="${sim.notes.length > 0 ? "ws-grid-2" : ""}">
      ${sim.notes.length > 0 ? `
      <div class="card">
        <div class="sec-mini-title">智能配装防呆与合轴风险诊断 (${sim.notes.length} 条)</div>
          <ul class="diag-list">
            ${sim.notes.map(n => {
              const cls =
                n.includes("警告") ||
                n.includes("冲突") ||
                n.includes("风险") ||
                n.includes("失效") ||
                n.includes("撞车") ||
                n.includes("断档") ||
                n.includes("不足") ||
                n.includes("稀释") ||
                n.includes("偏移")
                  ? "d-warn"
                  : "d-info";
              return `<li class="${cls}">${escHtml(n)}</li>`;
            }).join("")}
          </ul>
      </div>
      ` : ""}

      <div class="card" id="diagRadarCard">
        <div class="row" style="justify-content:space-between;gap:8px;margin-bottom:8px;">
          <div class="sec-mini-title" id="diagRadarTitle" style="margin:0;">${srCur.slotIdx + 1}号位【${escHtml(srCur.ch.n)}】六维乘区雷达透视 &amp; 队友转模达标表</div>
          <div class="dil-slot-switch" role="group" aria-label="切换乘区透视角色">
            ${sim.slotResults
              .map(
                (r: any) => `
              <button type="button" class="dil-pill-btn ${r.slotIdx === srCur.slotIdx ? "active" : ""}" data-diag-slot="${r.slotIdx}">
                ${r.slotIdx + 1}号·${escHtml(r.ch.n)}
              </button>
            `
              )
              .join("")}
          </div>
        </div>
        <div class="diag-radar-layout">
          <div class="diag-radar-svg-wrap" id="diagRadarSvgWrap">
            ${renderMultiplierRadarSvg(bdCur, srCur.ch)}
          </div>
          <div style="flex:1;min-width:0;">
            <div id="diagRadarPills">
              ${renderDiagRadarPillsHtml(bdCur, sim)}
            </div>
            ${threshItems.length > 0 ? `
              <div style="margin-top:8px;display:flex;flex-direction:column;gap:4px;font-size:12px;">
                ${threshItems.map(t => `
                  <div class="row" style="justify-content:space-between;">
                    <span><strong>${escHtml(t.who)}</strong> · ${escHtml(t.name)}</span>
                    <span class="mono ${t.ok ? "txt-ok" : "txt-warn"}">${t.cur} / ${t.target} ${t.ok ? "[满额]" : "[未满]"}</span>
                  </div>
                `).join("")}
              </div>
            ` : `<div class="muted" style="font-size:12px;margin-top:8px;">当前队伍无动态面板阈值转模限制。</div>`}
          </div>
        </div>
      </div>
    </div>
    ${renderMultiplierLedgerHtml(srCur)}
    <div id="dilutionAuditHost">
      ${
        dilResult
          ? renderDilutionAuditHtml(sim, dilResult, dilutionLoading)
          : dilutionLoading
            ? `<div class="dil-section" id="dilutionAuditPanel"><div class="lb-loading-box"><div class="lb-spinner" aria-hidden="true"></div><div><div class="lb-loading-title">Worker 后台正在精算乘区稀释、5号盘三强与 8 类首领抗压矩阵…</div><div class="lb-loading-sub">不阻塞主线程交互，计算完成后自动刷新</div></div></div></div>`
            : ""
      }
    </div>
  `;

  diagWrap.querySelectorAll<HTMLButtonElement>("[data-diag-slot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextIdx = Number(btn.dataset.diagSlot) || 0;
      if (nextIdx === diagInspectorSlotIdx) return;
      diagInspectorSlotIdx = nextIdx;
      updateDiagInspectorInPlace(diagWrap, sim, btn);
    });
  });
  const ledgerDet = document.getElementById("diagLedgerDetails") as HTMLDetailsElement | null;
  ledgerDet?.addEventListener("toggle", () => {
    diagLedgerOpen = !!ledgerDet.open;
  });

  if (dilResult) {
    bindDilutionAuditEvents(diagWrap, sim, dilResult);
  }
}

function fmtSignedPctItem(v: number, digits = 1): string {
  const pct = (Number(v) || 0) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(digits)}%`;
}

function renderLedgerSourceRows(items: Array<[string, string, number]>): string {
  const nonZero = items.filter(([, , raw]) => Math.abs(raw) > 1e-4);
  if (nonZero.length === 0) return `<div class="ledger-row muted"><span>无额外加成</span><span class="mono">0</span></div>`;
  return nonZero
    .map(
      ([lbl, valStr]) =>
        `<div class="ledger-row"><span>${escHtml(lbl)}</span><strong class="mono">${escHtml(valStr)}</strong></div>`
    )
    .join("");
}

function renderMultiplierLedgerBodyHtml(sr: any): string {
  const lg = sr?.bd?.ledger;
  if (!lg) return "";

  const b = lg.base;
  const c = lg.crit;
  const d = lg.dmg;
  const df = lg.def;
  const rs = lg.res;
  const st = lg.stun;
  const cats: any[] = sr.bd.catDmgShares || [];
  const maxCatPct = Math.max(0.1, ...cats.map((x) => x.dmgShare || 0));
  const rawSubParts: Record<string, number> = sr.bd.subParts || {};
  const subEntries = Object.entries(rawSubParts)
    .map(([k, v]) => ({ key: k, val: Number(v) || 0 }))
    .filter((x) => x.val > 0.5)
    .sort((a, b) => b.val - a.val);
  const subSum = subEntries.reduce((s, x) => s + x.val, 0) || 1;
  const maxSubShare = Math.max(0.1, ...subEntries.map((x) => x.val / subSum));
  const showSubStrip =
    subEntries.length >= 2 ||
    subEntries.some((x) => ["jinmie", "maim", "totalize", "shock_proc", "abloom", "disorder", "corruption", "vortex", "luminize"].includes(x.key));

  return `
      <div class="ledger-grid">
        <div class="ledger-box">
          <div class="ledger-box-head">
            <span>① 基础区 (${escHtml(b.label)})</span>
            <strong class="mono">${fmtNum(b.finalVal)}</strong>
          </div>
          ${renderLedgerSourceRows([
            ["局外基础转换", fmtNum(b.outCombatVal), b.outCombatVal],
            ["自身/额外能力%", fmtSignedPctItem(b.selfPct), b.selfPct],
            ["驱动盘4件套%", fmtSignedPctItem(b.setPct), b.setPct],
            ["音擎局内%", fmtSignedPctItem(b.wepPct), b.wepPct],
            ["队友局内%", fmtSignedPctItem(b.teamPct), b.teamPct],
            ["场地Buff%", fmtSignedPctItem(b.stagePct), b.stagePct],
            ["自身/音擎固定值", `+${fmtNum(b.selfFlat)}`, b.selfFlat],
            ["队友固定值拐", `+${fmtNum(b.teamFlat)}`, b.teamFlat]
          ])}
        </div>

        <div class="ledger-box">
          <div class="ledger-box-head">
            <span>② ${c.isArmorer ? "锋御撕裂区" : "双暴期望区"}</span>
            <strong class="mono">×${(c.mult || 1).toFixed(3)}</strong>
          </div>
          ${renderLedgerSourceRows([
            ["局外暴击率", `${(c.initCr * 100).toFixed(1)}%`, c.initCr],
            ["自身+套装+音擎暴击", fmtSignedPctItem(c.selfCr + c.setCr + c.wepCr), c.selfCr + c.setCr + c.wepCr],
            ["队友+场地暴击", fmtSignedPctItem(c.teamCr + c.stageCr), c.teamCr + c.stageCr],
            [c.isArmorer ? "基础撕裂伤" : "局外暴伤", `${(c.initCd * 100).toFixed(1)}%`, c.initCd],
            [c.isArmorer ? "自身/AA撕裂" : "自身+套装+音擎暴伤", fmtSignedPctItem(c.selfCd + c.setCd + c.wepCd), c.selfCd + c.setCd + c.wepCd],
            [c.isArmorer ? "队友+场地撕裂" : "队友+场地暴伤", fmtSignedPctItem(c.teamCd + c.stageCd), c.teamCd + c.stageCd]
          ])}
        </div>

        <div class="ledger-box">
          <div class="ledger-box-head">
            <span>③ 增伤乘区</span>
            <strong class="mono">×${(d.totalMult || 1).toFixed(3)}</strong>
          </div>
          ${renderLedgerSourceRows([
            ["5号盘属伤", fmtSignedPctItem(d.disc5Elem), d.disc5Elem],
            ["2件套属伤", fmtSignedPctItem(d.set2pc), d.set2pc],
            ["4件套增伤", fmtSignedPctItem(d.set4pc), d.set4pc],
            ["自身/核心/AA增伤", fmtSignedPctItem(d.selfAndAA), d.selfAndAA],
            ["音擎增伤", fmtSignedPctItem(d.wep), d.wep],
            ["队友增伤拐", fmtSignedPctItem(d.team), d.team],
            ["场地天气增伤", fmtSignedPctItem(d.stage), d.stage],
            ["招式专属加权", fmtSignedPctItem(d.skillCatWeighted), d.skillCatWeighted],
            ["独立增伤/秽盾系数", `×${(d.indepMult * d.miasmaMult).toFixed(3)}`, Math.abs(d.indepMult * d.miasmaMult - 1)]
          ])}
        </div>

        <div class="ledger-box">
          <div class="ledger-box-head">
            <span>④ 防御与穿透区</span>
            <strong class="mono">×${(df.mult || 1).toFixed(3)}</strong>
          </div>
          ${
            df.isRupture
              ? `<div class="ledger-row"><span>命破贯穿天生 100% 无视防御</span><strong class="mono txt-ok">×1.000</strong></div>`
              : renderLedgerSourceRows([
                  ["首领防御 / 等级基数K", `${Math.round(df.enemyDef)} / ${Math.round(df.defLvFactor)}`, 1],
                  ["自身/音擎无视防", fmtSignedPctItem(df.selfAndWepIgn), df.selfAndWepIgn],
                  ["队友减防 (妮可等)", fmtSignedPctItem(df.teamShred), df.teamShred],
                  ["场地无视防御", fmtSignedPctItem(df.stageShred), df.stageShred],
                  ["局外穿透率", fmtSignedPctItem(df.initPen), df.initPen],
                  ["队友穿透率 (丽娜等)", fmtSignedPctItem(df.teamPen), df.teamPen],
                  ["固定穿透值", `+${Math.round(df.penFlat)}`, df.penFlat]
                ])
          }
        </div>

        <div class="ledger-box">
          <div class="ledger-box-head">
            <span>⑤ 抗性乘区</span>
            <strong class="mono">×${(rs.mult || 1).toFixed(3)}</strong>
          </div>
          ${renderLedgerSourceRows([
            ["首领该属性初始抗性", `${(rs.enemyElemRes * 100).toFixed(0)}%`, 1],
            ["自身/AA无视抗性", fmtSignedPctItem(rs.selfAndAAIgn), rs.selfAndAAIgn],
            ["音擎无视抗性", fmtSignedPctItem(rs.wepIgn), rs.wepIgn],
            ["队友减抗", fmtSignedPctItem(rs.teamShred), rs.teamShred],
            ["场地全抗削减", fmtSignedPctItem(rs.stageShred), rs.stageShred]
          ])}
        </div>

        <div class="ledger-box">
          <div class="ledger-box-head">
            <span>⑥ 失衡易伤与倍率</span>
            <strong class="mono">×${(st.mult || 1).toFixed(3)}</strong>
          </div>
          ${renderLedgerSourceRows([
            ["失衡期占比 / 失衡倍率", `${(st.sShare * 100).toFixed(0)}% · ×${st.inStunVal.toFixed(2)}`, 1],
            ["非失衡易伤倍率", `×${st.outStunVal.toFixed(2)}`, 1],
            ["队友失衡易伤追加", fmtSignedPctItem(st.teamAdd), st.teamAdd],
            ["全程易伤 (如扳机)", fmtSignedPctItem(st.allTimeVuln), st.allTimeVuln],
            ["合轴动作放大系数", `×${(lg.extra?.swapActionMult || 1).toFixed(3)}`, Math.abs((lg.extra?.swapActionMult || 1) - 1)],
            ["技能等级/影画质变系数", `×${((lg.extra?.skillLvMult || 1) * (lg.extra?.procMult || 1) * (lg.extra?.aaProc || 1)).toFixed(3)}`, 1]
          ])}
        </div>
      </div>

      ${
        showSubStrip
          ? `
        <div class="ledger-cats-strip">
          <div class="sec-mini-title" style="margin-bottom:6px;">伤害构成与结算拆项（含烬灭 / 毁伤 / 决算 / 耀化 / 涡流 / 异放 / 紊乱 / 感电结算）</div>
          <div class="ledger-cats-grid">
            ${subEntries
              .map((sp) => {
                const share = sp.val / subSum;
                const isSettle = ["jinmie", "maim", "totalize", "shock_proc", "abloom", "disorder", "corruption", "vortex", "luminize"].includes(sp.key);
                return `
              <div class="ledger-cat-item">
                <div class="row" style="justify-content:space-between;font-size:11.5px;">
                  <span><strong>${escHtml(SUBPART_LABELS[sp.key] || sp.key)}</strong></span>
                  <span class="mono"><strong>${(share * 100).toFixed(1)}%</strong> <span class="muted">(${fmtNum(sp.val)})</span></span>
                </div>
                <div class="dil-track" style="margin-top:3px;"><div class="dil-fill ${isSettle ? "dil-tag-mid" : "dil-tag-high"}" style="width:${((share / maxSubShare) * 100).toFixed(1)}%"></div></div>
              </div>
            `;
              })
              .join("")}
          </div>
        </div>
      `
          : ""
      }

      ${
        cats.length > 0
          ? `
        <div class="ledger-cats-strip">
          <div class="sec-mini-title" style="margin-bottom:6px;">招式分类输出占比（加权计入专属增伤）</div>
          <div class="ledger-cats-grid">
            ${cats
              .map(
                (ct) => `
              <div class="ledger-cat-item">
                <div class="row" style="justify-content:space-between;font-size:11.5px;">
                  <span><strong>${escHtml(getMoveCatLabelZh(ct.key))}</strong>${ct.specDmgBonus > 0.005 ? ` <span class="muted">(+${Math.round(ct.specDmgBonus * 100)}%专伤)</span>` : ""}</span>
                  <span class="mono"><strong>${(ct.dmgShare * 100).toFixed(1)}%</strong></span>
                </div>
                <div class="dil-track" style="margin-top:3px;"><div class="dil-fill dil-tag-high" style="width:${((ct.dmgShare / maxCatPct) * 100).toFixed(1)}%"></div></div>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      `
          : ""
      }
  `;
}

function renderMultiplierLedgerHtml(sr: any): string {
  const curView = appStore.state.studioView || "build";
  if (curView !== "diag" && curView !== "all") return "";
  if (!sr?.bd?.ledger) return "";

  return `
    <details class="card ledger-card" id="diagLedgerDetails" style="margin-top:14px;" ${diagLedgerOpen ? "open" : ""}>
      <summary class="ledger-summary">
        <div>
          <span class="sec-mini-title" id="diagLedgerTitle" style="margin:0;">${sr.slotIdx + 1}号位【${escHtml(sr.ch.n)}】乘区来源明细账本 &amp; 招式分类占比</span>
          <span class="muted" style="font-size:11.5px;margin-left:8px;">逐项核对每个乘区的面板、音擎、套装、队友拐与场地来源</span>
        </div>
        <span class="badge b-info mono" id="diagLedgerBadge">${escHtml(sr.bd.formulaType)}</span>
      </summary>
      <div id="diagLedgerBody">
        ${renderMultiplierLedgerBodyHtml(sr)}
      </div>
    </details>
  `;
}

function patchDilutionHostInPlace(sim: any, dil: TeamDilutionAnalysis | null, isUpdating = false): void {
  const diagWrap = document.getElementById("sec02Diag");
  const host = document.getElementById("dilutionAuditHost");
  if (!diagWrap || !host) return;
  runWithPreservedScroll(
    () => {
      if (dil) {
        host.innerHTML = renderDilutionAuditHtml(sim, dil, isUpdating);
        bindDilutionAuditEvents(diagWrap, sim, dil);
      } else if (isUpdating) {
        host.innerHTML = `<div class="dil-section" id="dilutionAuditPanel"><div class="lb-loading-box"><div class="lb-spinner" aria-hidden="true"></div><div class="lb-loading-title">Worker 后台正在精算乘区稀释矩阵…</div></div></div>`;
      } else {
        host.innerHTML = "";
      }
      const lang = appStore.state.lang || "zh";
      if (lang !== "zh") localizeDOM(host, lang);
    },
    { lockEls: [host] }
  );
}

function computeCurrentDilutionAnalysis(sim: any): TeamDilutionAnalysis | null {
  const curView = appStore.state.studioView || "build";
  if (curView !== "diag" && curView !== "all") return null;
  if (!sim || !sim.slotResults || sim.slotResults.length === 0) return null;

  const validSlotIdxs: number[] = sim.slotResults.map((r: any) => r.slotIdx);
  if (!validSlotIdxs.includes(dilutionTargetSlotIdx)) {
    dilutionTargetSlotIdx = validSlotIdxs[0];
  }

  const key = `${currentSimSignature}|${dilutionTargetSlotIdx}`;
  if (key === dilutionMemoKey && dilutionMemoVal) {
    dilutionLoading = false;
    return dilutionMemoVal;
  }

  // Trigger asynchronous Worker offload (stale-while-revalidate prevents UI flicker)
  const reqSeq = ++dilutionReqSeq;
  dilutionLoading = true;
  const reqSlotIdx = dilutionTargetSlotIdx;
  const slotsSnapshot = deepClone(appStore.state.slots);
  const envSnapshot = deepClone(appStore.state.env);

  void runDilutionInWorker(slotsSnapshot, envSnapshot, undefined, reqSlotIdx, { latestWins: true })
    .then(({ result }) => {
      if (reqSeq !== dilutionReqSeq) return;
      dilutionMemoKey = key;
      dilutionMemoVal = result;
      dilutionLoading = false;
      const curV = appStore.state.studioView || "build";
      if (curV === "diag" || curV === "all") {
        patchDilutionHostInPlace(appStore.lastSimResult || sim, result, false);
      }
    })
    .catch((err: any) => {
      if (reqSeq !== dilutionReqSeq || err instanceof WorkerCancelledError) return;
      // Graceful main-thread fallback if Worker is unavailable
      const fallback = analyzeTeamDilution(
        slotsSnapshot,
        envSnapshot,
        appStore.lastSimResult || sim,
        reqSlotIdx,
        CHAR_MAP,
        SC_WEPS
      );
      dilutionMemoKey = key;
      dilutionMemoVal = fallback;
      dilutionLoading = false;
      const curV = appStore.state.studioView || "build";
      if (curV === "diag" || curV === "all") {
        patchDilutionHostInPlace(appStore.lastSimResult || sim, fallback, false);
      }
    });

  return dilutionMemoVal;
}

function renderDilutionEnvTableHtml(dil: TeamDilutionAnalysis): string {
  if (dilutionEnvTab === "stage") {
    const stageRowsHtml = dil.stages
      .map((s) => {
        const gainStr = s.stageId === "none" ? "基准 0.0%" : `${s.gainVsNone >= 0 ? "+" : ""}${(s.gainVsNone * 100).toFixed(1)}%`;
        const cls = s.gainVsNone >= 0.25 ? "txt-ok" : s.gainVsNone < -0.02 ? "txt-warn" : "";
        return `
          <tr class="${s.isCurrent ? "dil-row-active" : ""}">
            <td>
              <strong>${escHtml(s.shortName)}</strong>
              ${s.isCurrent ? `<span class="badge b-ok">当前</span>` : ""}
              <div class="muted" style="font-size:11px;">${escHtml(s.tag)}</div>
            </td>
            <td class="mono"><strong>${fmtNum(s.teamDps)}</strong></td>
            <td class="mono ${cls}"><strong>${gainStr}</strong></td>
            <td>
              <span class="mpill">5号 ${escHtml(s.bestD5Zh)}${s.d5Shifted ? ` <strong class="txt-warn">(变阵)</strong>` : ""}</span>
            </td>
            <td style="text-align:right;">
              <button type="button" class="btn btn-sm ${s.isCurrent ? "" : "btn-tonal"}" data-apply-stage="${escHtml(s.stageId)}" ${
                s.isCurrent ? "disabled" : ""
              }>${s.isCurrent ? "已启用" : "套用天气"}</button>
            </td>
          </tr>
        `;
      })
      .join("");

    return `
      <table class="dil-table">
        <thead>
          <tr>
            <th>深渊 / 危局 / 高塔天气</th>
            <th>实测全队 DPS</th>
            <th>相对无Buff增幅</th>
            <th>推荐5号盘</th>
            <th style="text-align:right;">快捷切换</th>
          </tr>
        </thead>
        <tbody>${stageRowsHtml}</tbody>
      </table>
    `;
  }

  const bossRowsHtml = dil.bosses
    .map((b) => {
      const retPct = b.retention * 100;
      const cls = retPct >= 95 ? "txt-ok" : retPct < 78 ? "txt-warn" : "";
      return `
        <tr>
          <td>
            <strong>${escHtml(b.shortName)}</strong>
            <div class="muted" style="font-size:11px;">${escHtml(b.specText)}</div>
          </td>
          <td class="mono"><strong>${fmtNum(b.teamDps)}</strong></td>
          <td class="mono ${cls}"><strong>${retPct.toFixed(1)}%</strong></td>
          <td class="mono">${(b.sShare * 100).toFixed(0)}%</td>
          <td>
            <span class="mpill">5号 ${escHtml(b.bestD5Zh)}${b.d5Shifted ? ` <strong class="txt-warn">(变阵)</strong>` : ""}</span>
          </td>
          <td style="text-align:right;">
            <button type="button" class="btn btn-sm btn-tonal" data-apply-boss="${escHtml(b.bossId)}">模拟首领</button>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <table class="dil-table">
      <thead>
        <tr>
          <th>首领 Boss 类型</th>
          <th>实测全队 DPS</th>
          <th>相对标准Boss保持率</th>
          <th>失衡覆盖率</th>
          <th>推荐5号盘</th>
          <th style="text-align:right;">快捷模拟</th>
        </tr>
      </thead>
      <tbody>${bossRowsHtml}</tbody>
    </table>
  `;
}

function renderDilutionBodyHtml(dil: TeamDilutionAnalysis): string {
  const maxMarg = Math.max(0.18, ...dil.marginals.map((m) => m.selfGain));
  const statusClassMap: Record<string, string> = {
    anti: "dil-tag-anti",
    high: "dil-tag-high",
    normal: "dil-tag-normal",
    heavy: "dil-tag-heavy",
    zero: "dil-tag-zero"
  };

  const marginalsHtml = dil.marginals
    .map((m) => {
      const pctW = Math.min(100, Math.max(0, (m.selfGain / maxMarg) * 100));
      return `
        <div class="dil-bar-row">
          <div class="dil-bar-meta">
            <span class="dil-bar-name"><strong>${escHtml(m.label)}</strong> <span class="muted">(${escHtml(m.unitLabel)})</span></span>
            <span class="dil-bar-nums mono">
              <span class="dil-tag ${statusClassMap[m.status] || ""}">${escHtml(m.statusLabel)}</span>
              <strong>+${(m.selfGain * 100).toFixed(1)}%</strong>
              <span class="muted" title="全队实时DPS净增幅">(队+${(m.teamGain * 100).toFixed(1)}%)</span>
            </span>
          </div>
          <div class="dil-track">
            <div class="dil-fill ${statusClassMap[m.status] || ""}" style="width:${pctW.toFixed(1)}%"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const disc5Html = dil.disc5.items
    .map((it) => {
      const scoreRatio = Math.max(0.75, 1 + it.relPct);
      const barW = Math.min(100, Math.max(12, ((scoreRatio - 0.72) / 0.28) * 100));
      return `
        <div class="dil-d5-row ${it.isBest ? "is-best" : ""}">
          <div class="dil-bar-meta">
            <span class="dil-bar-name">
              <strong>5号盘 · ${escHtml(it.label)}</strong>
              ${it.isBest ? `<span class="badge b-ok">最优解</span>` : ""}
              ${it.isCurrent ? `<span class="badge">当前方案</span>` : ""}
            </span>
            <span class="mono">
              <strong>${it.isBest ? "基准最优" : `${(it.relPct * 100).toFixed(1)}%`}</strong>
              <span class="muted">(${fmtNum(it.teamDps)} DPS)</span>
            </span>
          </div>
          <div class="dil-track">
            <div class="dil-fill ${it.isBest ? "dil-tag-high" : "dil-tag-normal"}" style="width:${barW.toFixed(1)}%"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const breakEvenHtml =
    dil.wt === "Rupture"
      ? `命破贯穿天生 100% 无视防御与秽盾，穿透率恒为 0% 收益；5号盘仅在【属伤%】与【生命%】之间择优。`
      : dil.pen24BreakEvenDmgBonus === null
      ? `当前减防/无视防御已达 100% 满额，穿透率已被完全稀释至 0% 收益，请勿装备穿透 5 号盘。`
      : `防御区临界精算：在当前 <strong>${Math.round(dil.enemyDef)}防</strong>、队内减防 <strong>${(
          dil.defShred * 100
        ).toFixed(0)}%</strong> 条件下，局内总增伤需超过 <strong>+${Math.round(
          dil.pen24BreakEvenDmgBonus * 100
        )}%</strong>（当前总增伤 <strong>+${Math.round(
          (dil.currentDmgM - 1) * 100
        )}%</strong>），【24%穿透】才会反超【30%属伤】。`;

  return `
      <div class="ws-grid-2">
        <div class="card">
          <div class="sec-mini-title">标准外拐边际收益对比（个人增幅 / 队内净增幅）</div>
          <div class="dil-bars-list">${marginalsHtml}</div>
        </div>

        <div class="card">
          <div class="sec-mini-title">5号盘三强精算裁定 &amp; 减防×穿透临界点</div>
          <div class="dil-bars-list">${disc5Html}</div>
          <div class="dil-breakeven-box">${breakEvenHtml}</div>
        </div>
      </div>

      <div class="card" style="margin-top:14px;">
        <div class="dil-matrix-head">
          <div>
            <div class="sec-mini-title" style="margin:0;">跨深渊天气 &amp; 8类首领 Boss 抗压实测矩阵</div>
            <div class="muted" style="font-size:11.5px;margin-top:2px;">基于当前三人阵容实时重算各环境下的伤害保持率与 5 号盘变阵，点击右侧按钮可直接套用测试</div>
          </div>
          <div class="dil-slot-switch" role="group" aria-label="切换环境或首领矩阵">
            <button type="button" class="dil-pill-btn ${dilutionEnvTab === "stage" ? "active" : ""}" data-dil-env-tab="stage">6大深渊天气</button>
            <button type="button" class="dil-pill-btn ${dilutionEnvTab === "boss" ? "active" : ""}" data-dil-env-tab="boss">8类首领Boss</button>
          </div>
        </div>

        <div class="dil-table-wrap" id="dilEnvTableWrap">
          ${renderDilutionEnvTableHtml(dil)}
        </div>
      </div>
  `;
}

function renderDilutionAuditHtml(sim: any, dil: TeamDilutionAnalysis, isUpdating = false): string {
  const slotBtnsHtml = sim.slotResults
    .map(
      (r: any) => `
      <button type="button" class="dil-pill-btn ${r.slotIdx === dilutionTargetSlotIdx ? "active" : ""}" data-dil-slot="${r.slotIdx}">
        ${r.slotIdx + 1}号位 · ${escHtml(r.ch.n)}
      </button>
    `
    )
    .join("");

  return `
    <div class="dil-section" id="dilutionAuditPanel">
      <div class="dil-headline-bar">
        <div class="dil-headline-copy">
          <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;">
            <div class="sec-mini-title" id="dilHeadlineTitle" style="margin:0;">实时乘区稀释与反稀释配装体检 · ${escHtml(dil.agentName)}</div>
            ${isUpdating ? `<span class="badge b-info mono">Worker 后台更新中…</span>` : ""}
          </div>
          <div class="dil-headline-text" id="dilHeadlineText">${escHtml(dil.headlineDiag)}</div>
        </div>
        <div class="dil-slot-switch" role="group" aria-label="切换体检角色">
          ${slotBtnsHtml}
        </div>
      </div>
      <div id="dilAuditBody">
        ${renderDilutionBodyHtml(dil)}
      </div>
    </div>
  `;
}

function bindDilutionTableButtons(container: HTMLElement, sim: any) {
  container.querySelectorAll<HTMLButtonElement>("[data-apply-stage]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const stageId = btn.dataset.applyStage || "none";
      pushUndoSnapshot(`套用场地天气：${STAGE_BUFFS[stageId]?.name || stageId}`);
      appStore.state.env.stageId = stageId;
      appStore.state.env.stageBuffs = deepClone(STAGE_BUFFS[stageId] || STAGE_BUFFS.none);
      appStore.state.env.highAggro = Boolean(appStore.state.env.stageBuffs?.highAggro);
      refreshAllUI();
      showUndoableToast(`✓ 已套用场地天气：${STAGE_BUFFS[stageId]?.name || stageId}`);
    });
  });

  container.querySelectorAll<HTMLButtonElement>("[data-apply-boss]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bossId = btn.dataset.applyBoss;
      const boss = BOSS_ARCHETYPES.find((x) => x.id === bossId);
      const carryElem = sim?.slotResults?.[0]?.ch?.eb || "Physical";
      if (!boss) return;
      pushUndoSnapshot(`套用抗性环境：${boss.label}`);
      const ov = boss.buildOverrides(carryElem);
      Object.assign(appStore.state.env, deepClone(ov));
      refreshAllUI();
      showUndoableToast(`✓ 已套用环境模板：${boss.label}`);
    });
  });
}

function bindDilutionBodyEvents(panel: HTMLElement, sim: any, dil: TeamDilutionAnalysis) {
  panel.querySelectorAll<HTMLButtonElement>("[data-dil-env-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextTab = btn.dataset.dilEnvTab === "boss" ? "boss" : "stage";
      if (nextTab === dilutionEnvTab) return;
      dilutionEnvTab = nextTab;
      const tableWrap = panel.querySelector<HTMLElement>("#dilEnvTableWrap");
      runWithPreservedScroll(
        () => {
          panel.querySelectorAll<HTMLButtonElement>("[data-dil-env-tab]").forEach((b) => {
            b.classList.toggle("active", b.dataset.dilEnvTab === dilutionEnvTab);
          });
          if (tableWrap) {
            tableWrap.innerHTML = renderDilutionEnvTableHtml(dil);
            bindDilutionTableButtons(tableWrap, sim);
            localizeDOM(tableWrap, appStore.state.lang || "zh");
          }
        },
        { anchorEl: btn, lockEls: [tableWrap] }
      );
    });
  });

  const tableWrap = panel.querySelector<HTMLElement>("#dilEnvTableWrap");
  if (tableWrap) bindDilutionTableButtons(tableWrap, sim);
}

function bindDilutionAuditEvents(diagWrap: HTMLElement, sim: any, initialDil: TeamDilutionAnalysis) {
  const panel = diagWrap.querySelector<HTMLElement>("#dilutionAuditPanel");
  if (!panel) return;

  panel.querySelectorAll<HTMLButtonElement>("[data-dil-slot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextIdx = Number(btn.dataset.dilSlot) || 0;
      if (nextIdx === dilutionTargetSlotIdx) return;
      dilutionTargetSlotIdx = nextIdx;
      const nextDil = computeCurrentDilutionAnalysis(sim);
      if (nextDil) {
        patchDilutionHostInPlace(sim, nextDil, dilutionLoading);
      }
    });
  });

  bindDilutionBodyEvents(panel, sim, initialDil);
}

function renderMultiplierRadarSvg(bd0: any, ch0: any): string {
  const lang = appStore.state.lang || "zh";
  const tr = (txt: string) => translateText(txt, lang);
  const clamp01 = (v: number) => Math.max(0.2, Math.min(1.0, v));

  const baseNorm =
    ch0?.wt === "Rupture"
      ? (bd0?.baseVal || 2000) / 3100
      : ch0?.wt === "Armorer"
      ? (bd0?.baseVal || 2400) / 3500
      : (bd0?.baseVal || 2800) / 4100;
  const critOrApNorm =
    ch0?.wt === "Anomaly" && ch0?.id !== "1091"
      ? (bd0?.c_ap || 320) / 470
      : ((bd0?.critM || 1) - 0.8) / 2.35;
  const dmgNorm = ((bd0?.dmgM || 1) - 0.85) / 1.55;
  const defNorm = (bd0?.defM || 0.5) / 1.0;
  const resNorm = ((bd0?.resM || 1) - 0.65) / 0.7;
  const stunNorm = ((bd0?.stunMult || 1) - 0.85) / 1.05;

  const axes = [
    { label: tr("基础区"), ratio: clamp01(baseNorm) },
    { label: ch0?.wt === "Anomaly" && ch0?.id !== "1091" ? tr("精通区") : tr("双暴区"), ratio: clamp01(critOrApNorm) },
    { label: tr("增伤区"), ratio: clamp01(dmgNorm) },
    { label: tr("防御穿透"), ratio: clamp01(defNorm) },
    { label: tr("抗性削减"), ratio: clamp01(resNorm) },
    { label: tr("失衡易伤"), ratio: clamp01(stunNorm) }
  ];

  const cx = 108;
  const cy = 94;
  const maxR = 62;
  const ptAt = (idx: number, rScale: number) => {
    const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 6;
    return [cx + Math.cos(ang) * maxR * rScale, cy + Math.sin(ang) * maxR * rScale];
  };

  const ringsSvg = [0.34, 0.67, 1.0]
    .map((rs) => {
      const pts = [0, 1, 2, 3, 4, 5]
        .map((i) => ptAt(i, rs).map((n) => n.toFixed(1)).join(","))
        .join(" ");
      return `<polygon points="${pts}" fill="none" stroke="var(--border)" stroke-opacity="${rs === 1 ? "0.7" : "0.35"}" stroke-width="1" />`;
    })
    .join("");

  const spokesSvg = [0, 1, 2, 3, 4, 5]
    .map((i) => {
      const [x, y] = ptAt(i, 1);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-opacity="0.35" stroke-width="1" />`;
    })
    .join("");

  const dataPts = axes.map((a, i) => ptAt(i, a.ratio));
  const polyPts = dataPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const dotsSvg = dataPts
    .map(
      ([x, y]) =>
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="var(--primary)" stroke="var(--card)" stroke-width="1.2" />`
    )
    .join("");

  const labelsSvg = axes
    .map((a, i) => {
      const [x, y] = ptAt(i, 1.25);
      const anchor = i === 0 || i === 3 ? "middle" : i < 3 ? "start" : "end";
      return `<text x="${x.toFixed(1)}" y="${(y + 3.5).toFixed(1)}" text-anchor="${anchor}" fill="var(--muted-foreground)" font-size="10.5" font-weight="600">${escHtml(a.label)}</text>`;
    })
    .join("");

  return `
    <svg data-no-i18n="1" viewBox="0 0 216 188" width="196" height="170" aria-label="Multiplier Radar">
      ${ringsSvg}
      ${spokesSvg}
      <polygon points="${polyPts}" fill="var(--primary)" fill-opacity="0.18" stroke="var(--primary)" stroke-width="1.7" />
      ${dotsSvg}
      ${labelsSvg}
    </svg>
  `;
}

// ============================================================================
// Section 03: 3-Slot Showcase Gear Cards + 4th-Slot Bangboo Bar
// ============================================================================
const SUB_SHORT_ZH: Record<string, string> = {
  CR: "暴击",
  CD: "暴伤",
  "ATK%": "大攻%",
  "HP%": "生命%",
  "DEF%": "防御%",
  AP: "精通",
  PEN: "穿透"
};

function computeSlotBuildRating(sl: any, sr: any, ch: any) {
  const bm = sl.buildMode || "auto";
  if (bm === "pieces" && Array.isArray(sl.pieces) && sl.pieces.length === 6) {
    const scored = scoreSixPiecesForAgent(sl.pieces, ch);
    return {
      grade: scored.overallGrade,
      effRolls: scored.effectiveRollsTotal,
      pieceSummaries: scored.pieceSummaries
    };
  }
  const weights = getEffectiveSubWeightsForAgent(ch);
  const curSub =
    bm === "auto"
      ? sl.subAuto === false && sl.sub
        ? sl.sub
        : sr?.bestSub || {}
      : sr?.bestSub || {};
  let eff = 0;
  if (bm === "panel") {
    eff = (sl.rolls ?? 28) + 3.0;
  } else {
    for (const [k, v] of Object.entries(curSub)) {
      eff += (Number(v) || 0) * (weights[k as keyof typeof weights] || 0);
    }
    eff += 3.0; // Optimal [4][5][6] main stats credit (consistent with scoreSixPiecesForAgent)
  }
  const rounded = Number(eff.toFixed(1));
  return {
    grade: gradeSixPiecesTotal(rounded),
    effRolls: rounded,
    pieceSummaries: null
  };
}

function buildPanelFromSheet(st: any, ch: any) {
  const os = st?.outSheet;
  return {
    hp: Math.round(os?.hp ?? st?.init_hp ?? ch?.hp ?? 11000),
    atk: Math.round(os?.atk ?? st?.init_atk ?? ch?.atk ?? 2800),
    def: Math.round(os?.def ?? st?.init_def ?? ch?.def ?? 800),
    cr: Number((((os?.cr ?? st?.init_cr ?? ch?.cr ?? 0.65) as number) * 100).toFixed(1)),
    cd: Number((((os?.cd ?? st?.init_cd ?? ch?.cd ?? 1.4) as number) * 100).toFixed(1)),
    elemBonus: Number((((os?.elemBonus ?? st?.m_elem ?? 0.3) as number) * 100).toFixed(1)),
    penRatio: Number((((os?.pen ?? st?.init_pen ?? 0) as number) * 100).toFixed(1)),
    penFlat: Math.round(os?.penFlat ?? st?.s_pen_flat ?? 0),
    ap: Math.round(os?.ap ?? st?.init_ap ?? ch?.ap ?? 120),
    am: Math.round(os?.am ?? st?.init_am ?? ch?.am ?? 100),
    imp: Math.round(os?.imp ?? st?.init_imp ?? ch?.imp ?? 90),
    er: Number(((os?.er ?? st?.init_er ?? ch?.er ?? 1.2) as number).toFixed(2)),
    includesEnterCombat: false
  };
}

function formatCritReqDisplay(req: CritRollRequirement | null) {
  if (!req) return null;
  const outPct = (req.targetOutCr * 100).toFixed(1);
  const combPct = Math.round(req.targetCombatCr * 100);
  const inBonusPct = (req.inCombatBonusCr * 100).toFixed(1);
  const zeroOutPct = (req.zeroSubOutCr * 100).toFixed(1);
  const gapPct = (req.gapFromZero * 100).toFixed(1);

  let needCompact = "";
  let needLong = "";
  if (req.isPanelMode) {
    needCompact = `局外需 ${outPct}%→${combPct}%`;
    needLong = `局外需 ${outPct}%（进战+${inBonusPct}% → ${combPct}%）`;
  } else if (req.pureCrRolls === 0) {
    needCompact = `局外${outPct}%→${combPct}% · 0词即满`;
    needLong = `局外需 ${outPct}%→${combPct}%：当前主词条/套装已满足，0 暴击副词条即可达标`;
  } else if (req.isArmorer && req.pureCrRolls > req.subCap) {
    needCompact = `局外${outPct}%→${combPct}% · 需${req.cappedCrRolls}暴+${req.extraCdRolls}暴伤(${req.totalNeedRolls}词)`;
    needLong = `局外需 ${outPct}%→${combPct}%：纯暴击需 ${req.pureCrRolls} 词，受单属性上限 ${req.subCap} 词约束 → 需 ${req.cappedCrRolls}暴+${req.extraCdRolls}暴伤 = ${req.totalNeedRolls} 词（当前预算 ${req.rollBudget} 词${req.exceedsBudget ? "不足" : "充足"}）`;
  } else {
    needCompact = `局外${outPct}%→${combPct}% · 需${req.pureCrRolls}暴`;
    needLong = `局外需 ${outPct}%→${combPct}%：当前配装需 ${req.pureCrRolls} 条暴击副词条（预算 ${req.rollBudget} 词${req.exceedsCap ? `，超单属性上限${req.subCap}词` : req.exceedsBudget ? "不足" : "充足"}）`;
  }

  let cls = "";
  let status = "";
  if (req.reached && req.overflowCr > 0.03) {
    cls = "warn";
    status = `溢出+${(req.overflowCr * 100).toFixed(1)}%`;
  } else if (req.reached) {
    cls = "ok";
    status = "已达标";
  } else if (req.exceedsBudget && !req.isPanelMode) {
    cls = "warn";
    status = `超${req.rollBudget}词预算`;
  } else if (req.isPanelMode) {
    status = `差${((req.targetCombatCr - req.curEvalCr) * 100).toFixed(1)}%≈${req.remRollsFromCur}暴`;
  } else if (req.isArmorer && req.remCdRollsFromCur > 0) {
    status = `差${req.remCrRollsFromCur > 0 ? `${req.remCrRollsFromCur}暴+` : ""}${req.remCdRollsFromCur}暴伤`;
  } else {
    status = `差${req.remRollsFromCur}暴`;
  }

  const wpTip =
    req.woodpeckerTotalRolls !== null && req.woodpeckerTotalRolls < req.totalNeedRolls
      ? `；换 2PC 啄木鸟(+8%暴击) 可降至 ${req.woodpeckerTotalRolls} 词`
      : "";
  const tooltip = req.isPanelMode
    ? `${needLong}。当前局外 ${(req.curOutCr * 100).toFixed(1)}% → 局内 ${(req.curEvalCr * 100).toFixed(1)}%`
    : `${needLong}。0副词条局外 ${zeroOutPct}%，缺口 ${gapPct}%（每条暴击+2.4%${req.isArmorer ? "，每条暴伤转+1.68%暴击" : ""}）${wpTip}。当前副词条暴击×${req.curCrRolls}${req.isArmorer ? `、暴伤×${req.curCdRolls}` : ""} → 局外 ${(req.curOutCr * 100).toFixed(1)}% / 局内 ${(req.curEvalCr * 100).toFixed(1)}%`;
  const detailLine = `${needLong}${wpTip}`;

  return { cls, text: needCompact, status, tooltip, detailLine };
}

function computeSlotSubstatGains(slotIdx: number, sim: any) {
  const sl = appStore.state.slots[slotIdx];
  const sr = sim.slotResults?.find((r: any) => r.slotIdx === slotIdx);
  if (!sl?.cid || !sr) return [];
  const ch = CHAR_MAP[sl.cid];
  if (!ch) return [];

  const memoKey = `${currentSimSignature}|${slotIdx}`;
  const cached = subGainMemo.get(memoKey);
  if (cached) return cached;

  let cands = ["CR", "CD", "ATK%", "PEN"];
  if (ch.wt === "Rupture") cands = ["CR", "CD", "HP%", "ATK%"];
  else if (ch.wt === "Armorer") cands = ["CR", "CD", "DEF%", "ATK%"];
  else if (ch.id === "1091") cands = ["CR", "CD", "ATK%", "AP"];
  else if (ch.wt === "Anomaly") cands = ["AP", "ATK%", "PEN", "CR"];
  else if (ch.id === "1451" || ch.id === "1341" || ch.id === "1661") cands = ["HP%", "CR", "CD", "ATK%"];

  const lockedSlots = appStore.state.slots.map((s, idx) => {
    if (!s?.cid) return null;
    const r = sim.slotResults?.find((x: any) => x.slotIdx === idx);
    if (!r) return deepClone(s);
    const copy = deepClone(s);
    if ((copy.buildMode || "auto") === "auto") {
      const manualMain = s.discAuto === false;
      copy.discAuto = false;
      copy.d4 = manualMain && s.d4 ? s.d4 : r.st?.d4 || "CR";
      copy.d5 = manualMain && s.d5 ? s.d5 : r.st?.d5 || "ELEM";
      copy.d6 = manualMain && s.d6 ? s.d6 : r.st?.d6 || "ATK%";
      copy.subAuto = false;
      copy.sub = { ...(s.subAuto === false && s.sub ? s.sub : r.bestSub || {}) };
    }
    return copy;
  });

  const baseSim = simulateTeamV2(lockedSlots, appStore.state.env, CHAR_MAP, SC_WEPS, {
    fastMode: true,
    skipSoloBaseline: true
  });
  const baseTeam = baseSim.teamDps || 1;
  const baseSr = baseSim.slotResults?.find((x: any) => x.slotIdx === slotIdx);
  const baseSelf = baseSr?.rawDmg || 1;
  const w = SC_WEPS[sl.wid];

  const rows = cands.map((sk) => {
    const nextSlots = lockedSlots.map((x) => (x ? deepClone(x) : null));
    const target = nextSlots[slotIdx]!;
    const bm = target.buildMode || "auto";
    if (bm === "pieces" && Array.isArray(target.pieces) && target.pieces[0]) {
      target.pieces[0].subs = {
        ...(target.pieces[0].subs || {}),
        [sk]: (Number(target.pieces[0].subs?.[sk]) || 0) + 1
      };
    } else if (bm === "panel" && target.panel) {
      if (sk === "CR") target.panel.cr = (target.panel.cr || 0) + 2.4;
      else if (sk === "CD") target.panel.cd = (target.panel.cd || 0) + 4.8;
      else if (sk === "PEN") target.panel.penFlat = (target.panel.penFlat || 0) + 9;
      else if (sk === "AP") target.panel.ap = (target.panel.ap || 0) + 9;
      else if (sk === "ATK%") target.panel.atk = (target.panel.atk || 0) + (ch.atk + (w?.batk || 0)) * 0.03;
      else if (sk === "HP%") target.panel.hp = (target.panel.hp || 0) + ch.hp * 0.03;
      else if (sk === "DEF%") target.panel.def = (target.panel.def || 0) + (ch.def + (w?.bdef || 0)) * 0.048;
    } else {
      target.sub = { ...(target.sub || {}), [sk]: (Number(target.sub?.[sk]) || 0) + 1 };
    }

    const tSim = simulateTeamV2(nextSlots, appStore.state.env, CHAR_MAP, SC_WEPS, {
      fastMode: true,
      skipSoloBaseline: true
    });
    const tSr = tSim.slotResults?.find((x: any) => x.slotIdx === slotIdx);
    const teamGain = Math.max(0, ((tSim.teamDps || 0) / baseTeam - 1) * 100);
    const selfGain = Math.max(0, ((tSr?.rawDmg || 0) / baseSelf - 1) * 100);
    return { key: sk, label: SUB_SHORT_ZH[sk] || sk, teamGain, selfGain };
  });

  const maxTeam = Math.max(...rows.map((r) => r.teamGain), 0);
  const useSelf = maxTeam < 0.12;
  const maxRef = Math.max(0.01, ...rows.map((r) => (useSelf ? r.selfGain : r.teamGain)));

  const sorted = rows
    .map((r) => {
      const pct = useSelf ? r.selfGain : r.teamGain;
      return {
        ...r,
        pct,
        useSelf,
        barPct: Math.min(100, (pct / maxRef) * 100)
      };
    })
    .sort((a, b) => b.pct - a.pct);

  subGainMemo.set(memoKey, sorted);
  return sorted;
}

function formatBangbooStarSummary(scaledBb: ReturnType<typeof resolveScaledBangboo>): string {
  if (!scaledBb || scaledBb.id === "none") return "";
  const parts: string[] = [];
  if (scaledBb.id === "b_sleepwalker" && scaledBb.sleepwalkerMult) {
    parts.push(`挽昼独立+${((scaledBb.sleepwalkerMult - 1) * 100).toFixed(2).replace(/\.?0+$/, "")}%`);
  }
  if (scaledBb.id === "b_pompom" && scaledBb.pompomMult) {
    parts.push(`未知之域独立+${((scaledBb.pompomMult - 1) * 100).toFixed(2).replace(/\.?0+$/, "")}%`);
  }
  if ((scaledBb.teamDmg || 0) > 0) parts.push(`增伤+${(scaledBb.teamDmg * 100).toFixed(1)}%`);
  if ((scaledBb.teamAtkFlat || 0) > 0) parts.push(`攻+${scaledBb.teamAtkFlat}`);
  if ((scaledBb.teamAp || 0) > 0) parts.push(`精通+${scaledBb.teamAp}`);
  if ((scaledBb.teamSheer || 0) > 0) parts.push(`贯穿+${scaledBb.teamSheer}`);
  if ((scaledBb.erFlat || 0) > 0) parts.push(`回能+${scaledBb.erFlat.toFixed(2)}/s`);
  if ((scaledBb.dazeBonus || 0) > 0) parts.push(`削韧+${(scaledBb.dazeBonus * 100).toFixed(1)}%`);
  const buEntries = Object.entries(scaledBb.elemBuildup || {}).filter(([, v]) => (Number(v) || 0) >= 0.10);
  if (buEntries.length > 0 && parts.length < 3) {
    const [eb, val] = buEntries[0];
    const elZh = ALL_ELEMENTS.find((x) => x.eb === eb)?.zh || eb;
    parts.push(`${elZh}积蓄+${Math.round(Number(val) * 100)}%`);
  }
  return parts.slice(0, 3).join(" · ");
}

const slotMobileKpiOpen: [boolean, boolean, boolean] = [false, false, false];

function refreshSingleSlotCardOnly(slotIdx: number): void {
  const grid = document.getElementById("sec03SlotGrid");
  const sim = appStore.lastSimResult;
  if (!grid || !sim) return;
  const curLang: LangCode = appStore.state.lang || "zh";
  const card = grid.querySelector<HTMLElement>(`.slot-card[data-morph-key="slot-${slotIdx}"]`);
  if (!card) {
    renderSection03SlotCards(sim);
    return;
  }
  const tpl = document.createElement("template");
  tpl.innerHTML = renderSingleSlotCard(slotIdx, sim);
  if (curLang !== "zh") localizeDOM(tpl.content, curLang);
  const nextCard = tpl.content.firstElementChild as HTMLElement | null;
  if (!nextCard) return;
  // Morph only this card's inner HTML & class/style so the other 2 cards and simulation stay untouched
  if (card.className !== nextCard.className) card.className = nextCard.className;
  const nextStyle = nextCard.getAttribute("style") || "";
  if ((card.getAttribute("style") || "") !== nextStyle) card.setAttribute("style", nextStyle);
  morphContainerHtml(card, nextCard.innerHTML, { lang: "zh" });
  const slotUiState = `${JSON.stringify(appStore.state.slotSheetOpen)}|${JSON.stringify(appStore.state.slotTuneOpen)}|${JSON.stringify(appStore.state.slotAdvOpen)}|${Object.keys(enkaVault.agents || {}).length}|${enkaVault.discPool.length}`;
  sectionRenderedSig.sec03 = `${currentSimSignature}|${curLang}|${slotUiState}`;
}

function renderSection03SlotCards(sim: any) {
  const bbBar = document.getElementById("sec03BangbooBar");
  const grid = document.getElementById("sec03SlotGrid");
  if (!bbBar || !grid) return;

  const curLang: LangCode = appStore.state.lang || "zh";
  const curBb = BANGBOO_MAP[appStore.state.env.bangbooId] || BANGBOOS[0];
  const curBbStar = curBb.id === "none" ? 0 : (appStore.state.env.bangbooStar ?? getDefaultBangbooStar(curBb));
  const scaledBb = resolveScaledBangboo(curBb, curBbStar);
  const bbSummary = formatBangbooStarSummary(scaledBb);

  morphContainerHtml(
    bbBar,
    `<span class="badge b-info">4号位邦布</span>
    <button type="button" class="bb-picker-trigger" id="bangbooPickerBtn" title="${escHtml(curBb.desc || "点击搜索并更换4号位邦布")}" aria-label="更换4号位邦布">
      ${renderBangbooAvatar(curBb.id, curBb.n, curBb.r, curBb.elem, "bb-sm")}
      <span class="bb-picker-copy">
        <span class="bb-picker-name">${curBb.id === "none" ? escHtml(curBb.n) : `[${escHtml(curBb.r)}] ${escHtml(curBb.n)}`}</span>
        ${curBb.id !== "none" && curBb.camp ? `<span class="bb-picker-camp">${escHtml(curBb.camp)}</span>` : ""}
      </span>
      <span class="socket-caret" data-no-i18n>▾</span>
    </button>
    ${
      curBb.id !== "none"
        ? `<div class="bb-star-group" role="group" aria-label="邦布星级" title="切换邦布星级（1★~5★实时缩放增益、削韧、异常积蓄与连携直伤）">
            ${[1, 2, 3, 4, 5].map(st => `<button type="button" class="bb-star-btn ${curBbStar === st ? "active" : ""}" data-bb-star="${st}" aria-pressed="${curBbStar === st ? "true" : "false"}" data-no-i18n>${st}★</button>`).join("")}
          </div>`
        : ""
    }
    ${bbSummary ? `<span class="bb-star-effect" title="${escHtml(curBb.desc)}">${escHtml(bbSummary)}</span>` : ""}
    <label class="chk-pill"><input type="checkbox" id="includeBbDmgChk" ${appStore.state.env.includeBangbooDmg !== false ? "checked" : ""}> 计入直伤 (+${fmtNum(sim.bangbooDmg)})</label>
    <button type="button" class="btn btn-xs btn-ghost" id="editBangbooBtn">精改邦布</button>`,
    { lang: curLang }
  );

  if (bbBar.dataset.delegatedBound !== "1") {
    bbBar.dataset.delegatedBound = "1";
    bbBar.addEventListener("change", (ev) => {
      const target = ev.target as HTMLInputElement | null;
      if (!target) return;
      if (target.id === "includeBbDmgChk") {
        appStore.state.env.includeBangbooDmg = target.checked;
        refreshAllUI();
      }
    });
    bbBar.addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const bbPickBtn = target.closest<HTMLButtonElement>("#bangbooPickerBtn");
      if (bbPickBtn) {
        const activeM = getActiveMembersForUI();
        const curId = appStore.state.env.bangbooId || "none";
        const curDef = BANGBOO_MAP[curId];
        const curSt = curDef && curDef.id !== "none" ? (appStore.state.env.bangbooStar ?? getDefaultBangbooStar(curDef)) : 3;
        openBangbooPickerModal({
          title: "选择 4号位协同邦布",
          subtitle: "支持按名称 / 阵营 / 属性筛选并实时预览星级效果",
          currentBid: curId,
          currentStar: curSt,
          allowNone: true,
          squadElems: activeM.map((m) => m.ch.eb).filter(Boolean),
          squadCamps: activeM.map((m) => m.ch.camp).filter(Boolean),
          returnFocusEl: bbPickBtn,
          onSelect: (nextId) => {
            const prevBb = BANGBOO_MAP[appStore.state.env.bangbooId];
            const nextBb = BANGBOO_MAP[nextId];
            pushUndoSnapshot(`更换邦布 → ${nextBb?.n || nextId}`);
            appStore.state.env.bangbooId = nextId;
            if (nextBb && nextBb.id !== "none" && (!prevBb || prevBb.id === "none" || prevBb.r !== nextBb.r)) {
              appStore.state.env.bangbooStar = getDefaultBangbooStar(nextBb);
            }
            ensureTimelineInitialized(false);
            refreshAllUI();
          }
        });
        return;
      }
      const starBtn = target.closest<HTMLButtonElement>("[data-bb-star]");
      if (starBtn) {
        const nextStar = Math.max(1, Math.min(5, Number(starBtn.dataset.bbStar) || 1));
        if (nextStar === appStore.state.env.bangbooStar) return;
        pushUndoSnapshot(`调整邦布星级 → ${nextStar}★`);
        appStore.state.env.bangbooStar = nextStar;
        ensureTimelineInitialized(false);
        refreshAllUI();
        return;
      }
      if (target.closest("#editBangbooBtn")) {
        openCustomWorkshop("bangboos", appStore.state.env.bangbooId);
      }
    });
  }

  morphContainerHtml(
    grid,
    [0, 1, 2].map((slotIdx) => renderSingleSlotCard(slotIdx, sim)).join(""),
    { lang: curLang }
  );
  bindSlotCardEvents(grid);
}

function renderSingleSlotCard(slotIdx: number, sim: any) {
  const sl = appStore.state.slots[slotIdx];
  const roleHint = slotIdx === 0 ? "01 // 主力核心输出" : `0${slotIdx + 1} // 副C · 击破 · 支援拐`;

  if (!sl || !sl.cid || !CHAR_MAP[sl.cid]) {
    return `
      <div class="slot-card empty-slot" data-morph-key="slot-${slotIdx}">
        <div class="slot-watermark" data-no-i18n>0${slotIdx + 1}</div>
        <div class="slot-dossier-head">
          <span class="badge">${roleHint}</span>
          <span class="muted">当前空置</span>
        </div>
        <div class="empty-slot-cta">
          <button type="button" class="empty-slot-picker" data-slot-char-open="${slotIdx}">
            <span class="empty-plus" data-no-i18n>+</span>
            <span>点击选择上阵代理人</span>
            <span class="empty-slot-hint">支持头像速选 · 关键词/职业/属性搜索</span>
          </button>
        </div>
      </div>
    `;
  }

  const ch = CHAR_MAP[sl.cid];
  const sr = sim.slotResults.find((r: any) => r.slotIdx === slotIdx);
  const st = sr?.st;
  const bd = sr?.bd;
  const bm = sl.buildMode || "auto";
  const elemHex = ELEM_ACCENT_HEX[ch.eb] || getAgentAccentHex(ch.id, "#ffe01b");
  const splashUrl = getAgentSplashUrl(ch.id);
  const fullArtUrl = getAgentFullArtUrl(ch.id) || splashUrl;

  const sameWeps = WEP_LIST.filter(w => w.wt === ch.wt);
  const otherWeps = WEP_LIST.filter(w => w.wt !== ch.wt);
  const curWep = SC_WEPS[sl.wid] || sameWeps[0] || WEP_LIST[0];

  const setList = Object.values(DISC_SETS);
  const set2List = setList.filter(s => s.id !== "无");
  const curFourId = sr?.fourPc || sl.fourPc || "无";
  const curTwoId = sr?.twoPc || sl.twoPc || "啄木";
  const curFourObj = DISC_SETS[curFourId];
  const curTwoObj = DISC_SETS[curTwoId];

  // Ensure pieces exist if in pieces mode before scoring
  if (bm === "pieces" && (!Array.isArray(sl.pieces) || sl.pieces.length !== 6)) {
    sl.pieces = buildDefaultSixPieces(ch, sl.fourPc, sl.twoPc, st?.d4 || "CR", st?.d5 || "ELEM", st?.d6 || "ATK%", sr?.bestSub || { CR: 10, CD: 10, "ATK%": 8 });
  }

  const rating = computeSlotBuildRating(sl, sr, ch);
  const critReqDisp = formatCritReqDisplay(computeCritRollRequirement(sr, sl, appStore.state.env));
  const tuneOpen = Boolean(appStore.state.slotTuneOpen?.[slotIdx]) || bm !== "auto";
  const advOpen = Boolean(appStore.state.slotAdvOpen?.[slotIdx]);
  const subGains = tuneOpen ? computeSlotSubstatGains(slotIdx, sim) : [];

  // Compute active [4][5][6] disc main stat keys for inline selectors
  const bestParts = typeof sr?.bestDisc === "string" ? sr.bestDisc.split("/") : [];
  const d4Main = bm === "pieces" && sl.pieces?.[3] ? sl.pieces[3].main : (sl.discAuto === false && sl.d4 ? sl.d4 : (st?.d4 || bestParts[0] || "CR"));
  const d5Main = bm === "pieces" && sl.pieces?.[4] ? sl.pieces[4].main : (sl.discAuto === false && sl.d5 ? sl.d5 : (st?.d5 || bestParts[1] || "ELEM"));
  const d6Main = bm === "pieces" && sl.pieces?.[5] ? sl.pieces[5].main : (sl.discAuto === false && sl.d6 ? sl.d6 : (st?.d6 || bestParts[2] || "ATK%"));

  let buildModePanelHtml = "";
  if (bm === "auto") {
    const subMode = resolveSubAllocMode(sl);
    const curSub = subMode === "custom" && sl.sub ? sl.sub : (sr?.bestSub || { CR: 10, CD: 10, "ATK%": 8 });
    buildModePanelHtml = `
      <div class="bm-box">
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:4px 8px;">
          <label class="chk-pill"><input type="checkbox" data-slot-discauto="${slotIdx}" ${sl.discAuto !== false ? "checked" : ""}> 自动寻优[4][5][6]主词条</label>
          <span class="mono muted" style="font-size:10.5px;">最优解: <strong style="color:var(--foreground);">${escHtml(fmtDiscZh(sr?.bestDisc))}</strong></span>
        </div>
        ${sl.discAuto === false ? `
          <div class="ws-grid-3">
            <label class="ws-field"><span>[4]号盘主词条</span><select data-slot-d4="${slotIdx}">${DISC_SLOT4_MAINS.map(m => `<option value="${m}" ${(sl.d4 || st?.d4) === m ? "selected" : ""}>${DISC_MAIN_ZH[m]}</option>`).join("")}</select></label>
            <label class="ws-field"><span>[5]号盘主词条</span><select data-slot-d5="${slotIdx}">${DISC_SLOT5_MAINS.map(m => `<option value="${m}" ${(sl.d5 || st?.d5) === m ? "selected" : ""}>${DISC_MAIN_ZH[m]}</option>`).join("")}</select></label>
            <label class="ws-field"><span>[6]号盘主词条</span><select data-slot-d6="${slotIdx}">${DISC_SLOT6_MAINS.map(m => `<option value="${m}" ${(sl.d6 || st?.d6) === m ? "selected" : ""}>${DISC_MAIN_ZH[m]}</option>`).join("")}</select></label>
          </div>
        ` : ""}
        <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <label style="font-size:11px;flex:1;min-width:130px;">有效副词条预算: <strong class="mono" style="color:var(--foreground);">${sl.rolls ?? 28}</strong> 词条
            <input type="range" min="10" max="42" step="1" value="${sl.rolls ?? 28}" data-slot-rolls="${slotIdx}">
          </label>
          <div class="sub-mode-seg" role="group" aria-label="词条分配模式">
            <button type="button" class="sub-mode-btn ${subMode === "optimal" ? "active" : ""}" data-slot-submode="${slotIdx}:optimal" title="逐条边际爬山+局部交换，1词条精度求出理论最高伤分配">极限最优</button>
            <button type="button" class="sub-mode-btn ${subMode === "fast" ? "active" : ""}" data-slot-submode="${slotIdx}:fast" title="按常规 3 词条步长快速均衡分配">快速均衡</button>
            <button type="button" class="sub-mode-btn ${subMode === "custom" ? "active" : ""}" data-slot-submode="${slotIdx}:custom" title="手动逐项填写各副词条条数">自定义</button>
          </div>
        </div>
        ${subMode === "custom" ? `
          <div class="ws-grid-5">
            ${["CR", "CD", "ATK%", "HP%", "DEF%", "AP", "PEN", "ATK_FLAT"].map(sk => {
              const meta = DISC_SUB_META.find(x => x.key === sk);
              return `<label class="ws-field"><span>${meta?.zh || sk}</span><input type="number" min="0" max="30" step="1" value="${curSub[sk] || 0}" data-slot-subk="${slotIdx}:${sk}"></label>`;
            }).join("")}
          </div>
        ` : `<div class="muted mono" style="font-size:11px;">${subMode === "optimal" ? "精准最优" : "快速分配"}: ${Object.entries(sr?.bestSub || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k}×${v}`).join(" · ") || "无"}</div>`}
        ${critReqDisp ? `<div class="muted" style="font-size:10.5px;margin-top:4px;line-height:1.4;">满暴词条参考：${escHtml(critReqDisp.detailLine)}</div>` : ""}
      </div>
    `;
  } else if (bm === "pieces") {
    const pIdx = sl.activePieceIdx ?? 0;
    const curP = sl.pieces[pIdx];
    const mainPool = pIdx === 0 ? ["HP_FLAT"] : pIdx === 1 ? ["ATK_FLAT"] : pIdx === 2 ? ["DEF_FLAT"] : pIdx === 3 ? DISC_SLOT4_MAINS : pIdx === 4 ? DISC_SLOT5_MAINS : DISC_SLOT6_MAINS;
    const pieceRollSum = Object.values(curP.subs || {}).reduce((a: number, b: any) => a + (Number(b) || 0), 0);

    buildModePanelHtml = `
      <div class="bm-box">
        <div class="row" style="justify-content:space-between;gap:6px;">
          <span class="muted" style="font-size:11px;">正在精调 <strong>[${pIdx + 1}]号盘</strong> · 合计 <strong>${Number(pieceRollSum.toFixed(1))}</strong> 词条 · 激活 <strong>${escHtml(sr?.fourPc || "无")}4+${escHtml(sr?.twoPc || "无")}2</strong></span>
          <div class="row" style="gap:4px;">
            <button type="button" class="btn btn-xs btn-primary" data-slot-pool-opt="${slotIdx}" title="从本地驱动盘池通过 Web Worker 后台计算最优6盘搭配">盘池寻优(${enkaVault.discPool.length})</button>
            <button type="button" class="btn btn-xs" data-piece-autofill="${slotIdx}" title="按当前最优套装重置6张盘">重置6盘</button>
          </div>
        </div>
        <div class="ws-grid-2">
          <label class="ws-field"><span>[${pIdx + 1}]号盘所属套装</span>
            <select data-piece-set="${slotIdx}">${set2List.map(s => `<option value="${escHtml(s.id)}" ${curP.set === s.id ? "selected" : ""}>${escHtml(s.name)}</option>`).join("")}</select>
          </label>
          <label class="ws-field"><span>[${pIdx + 1}]号盘主词条</span>
            <select data-piece-main="${slotIdx}" ${pIdx < 3 ? "disabled" : ""}>${mainPool.map(m => `<option value="${m}" ${curP.main === m ? "selected" : ""}>${DISC_MAIN_LONG_ZH[m] || m}</option>`).join("")}</select>
          </label>
        </div>
        <div class="ws-grid-5">
          ${DISC_SUB_META.map(meta => `
            <label class="ws-field">
              <span>${meta.zh}</span>
              <input type="number" min="0" max="6" step="0.5" value="${curP.subs?.[meta.key] || 0}" data-piece-sub="${slotIdx}:${meta.key}">
            </label>
          `).join("")}
        </div>
      </div>
    `;
  } else {
    if (!sl.panel) {
      sl.panel = buildPanelFromSheet(st, ch);
    }
    const pn = sl.panel;
    buildModePanelHtml = `
      <div class="bm-box">
        <div class="row" style="justify-content:space-between;">
          <span class="muted" style="font-size:11px;">直填角色详情页局外面板（含音擎副词条与2件套）：</span>
          <button type="button" class="btn btn-xs" data-panel-sync="${slotIdx}">同步自动初值</button>
        </div>
        <div class="ws-grid-4">
          <label class="ws-field"><span>局外生命</span><input type="number" step="50" value="${pn.hp}" data-panel-f="${slotIdx}:hp"></label>
          <label class="ws-field"><span>局外攻击</span><input type="number" step="20" value="${pn.atk}" data-panel-f="${slotIdx}:atk"></label>
          <label class="ws-field"><span>局外防御</span><input type="number" step="10" value="${pn.def}" data-panel-f="${slotIdx}:def"></label>
          <label class="ws-field"><span>暴击率%</span><input type="number" step="0.5" value="${pn.cr}" data-panel-f="${slotIdx}:cr"></label>
          <label class="ws-field"><span>暴伤%</span><input type="number" step="1" value="${pn.cd}" data-panel-f="${slotIdx}:cd"></label>
          <label class="ws-field"><span>属伤加成%</span><input type="number" step="1" value="${pn.elemBonus}" data-panel-f="${slotIdx}:elemBonus"></label>
          <label class="ws-field"><span>穿透率%</span><input type="number" step="1" value="${pn.penRatio}" data-panel-f="${slotIdx}:penRatio"></label>
          <label class="ws-field"><span>固定穿透</span><input type="number" step="9" value="${pn.penFlat}" data-panel-f="${slotIdx}:penFlat"></label>
          <label class="ws-field"><span>异常精通</span><input type="number" step="5" value="${pn.ap}" data-panel-f="${slotIdx}:ap"></label>
          <label class="ws-field"><span>异常掌控</span><input type="number" step="1" value="${pn.am}" data-panel-f="${slotIdx}:am"></label>
          <label class="ws-field"><span>冲击力</span><input type="number" step="1" value="${pn.imp}" data-panel-f="${slotIdx}:imp"></label>
          <label class="ws-field"><span>能量回复</span><input type="number" step="0.05" value="${pn.er}" data-panel-f="${slotIdx}:er"></label>
        </div>
      </div>
    `;
  }

  const effSh = bd?.shares || ch.prof?.shares || { basic: 0.3, dash: 0.1, ex: 0.25, chain: 0.12, ult: 0.23, aftershock: 0 };
  const cSh = sl.customShares || {
    basic: Math.round((effSh.basic || 0) * 100),
    dash: Math.round((effSh.dash || 0) * 100),
    ex: Math.round((effSh.ex || 0) * 100),
    chain: Math.round((effSh.chain || 0) * 100),
    ult: Math.round((effSh.ult || 0) * 100),
    aftershock: Math.round((effSh.aftershock || 0) * 100)
  };
  const se = sl.slotExtra || {};
  const hasVaultRec = Boolean(enkaVault.agents[ch.id]);

  // Smart 4-cell live combat telemetry per specialty (includes self, W-Engine, 4pc, teammate & stage buffs)
  const fmtCombatCr = (v: number) => {
    const p = (v || 0) * 100;
    return Math.abs(p - Math.round(p)) < 0.05 ? String(Math.round(p)) : p.toFixed(1);
  };
  const stat1Label = ch.wt === "Rupture" ? "局内贯穿" : ch.wt === "Armorer" ? "局内防御" : "局内攻击";
  const stat1Val =
    ch.wt === "Rupture" || ch.wt === "Armorer"
      ? fmtNum(bd?.baseVal || st?.init_atk)
      : fmtNum(bd?.combat_atk || st?.init_atk);
  const stat2Label = ch.wt === "Anomaly" ? "精通 / 掌控" : "局内双暴";
  const stat2Val =
    ch.wt === "Anomaly"
      ? `${Math.round(bd?.c_ap || st?.init_ap || 0)} / ${Math.round((st?.init_am || 0) + (st?.eff?.c_am_flat || 0))}`
      : `${fmtCombatCr(bd?.c_cr || 0)}/${((bd?.c_cd || 0) * 100).toFixed(0)}%`;

  const baseL = bd?.ledger?.base;
  const critL = bd?.ledger?.crit;
  const stat1Parts: string[] = [];
  if (baseL) {
    stat1Parts.push(`局外 ${fmtNum(baseL.outCombatVal)}`);
    if (Math.abs(baseL.selfPct || 0) > 1e-4) stat1Parts.push(`自身 ${(baseL.selfPct * 100).toFixed(1)}%`);
    if (Math.abs(baseL.setPct || 0) > 1e-4) stat1Parts.push(`4件套 ${(baseL.setPct * 100).toFixed(1)}%`);
    if (Math.abs(baseL.wepPct || 0) > 1e-4) stat1Parts.push(`音擎 ${(baseL.wepPct * 100).toFixed(1)}%`);
    if (Math.abs(baseL.teamPct || 0) > 1e-4) stat1Parts.push(`队友 ${(baseL.teamPct * 100).toFixed(1)}%`);
    if (Math.abs(baseL.stagePct || 0) > 1e-4) stat1Parts.push(`场地 ${(baseL.stagePct * 100).toFixed(1)}%`);
    if (Math.abs(baseL.selfFlat || 0) > 0.5) stat1Parts.push(`自身固定 +${Math.round(baseL.selfFlat)}`);
    if (Math.abs(baseL.teamFlat || 0) > 0.5) stat1Parts.push(`队友固定 +${Math.round(baseL.teamFlat)}`);
  }
  const stat1Title = baseL
    ? `${stat1Label} ${stat1Val}（已含队友与场地增益）：${stat1Parts.join(" + ")}`
    : `${stat1Label}（已含队友与场地增益）`;

  let stat2Title = "";
  if (ch.wt === "Anomaly") {
    stat2Title = `局内异常精通 ${Math.round(bd?.c_ap || st?.init_ap || 0)} / 掌控 ${Math.round((st?.init_am || 0) + (st?.eff?.c_am_flat || 0))}（已含音擎、4件套、队友与场地增益）`;
  } else if (critL) {
    const crParts = [`局外 ${(critL.initCr * 100).toFixed(1)}%`];
    if (Math.abs(critL.selfCr || 0) > 1e-4) crParts.push(`自身/核心 +${(critL.selfCr * 100).toFixed(1)}%`);
    if (Math.abs(critL.setCr || 0) > 1e-4) crParts.push(`4件套 +${(critL.setCr * 100).toFixed(1)}%`);
    if (Math.abs(critL.wepCr || 0) > 1e-4) crParts.push(`音擎 +${(critL.wepCr * 100).toFixed(1)}%`);
    if (Math.abs(critL.teamCr || 0) > 1e-4) crParts.push(`队友 +${(critL.teamCr * 100).toFixed(1)}%`);
    if (Math.abs(critL.stageCr || 0) > 1e-4) crParts.push(`场地 +${(critL.stageCr * 100).toFixed(1)}%`);

    const cdLabel = critL.isArmorer ? "锐暴伤" : "暴伤";
    const cdParts = [`${critL.isArmorer ? "基础" : "局外"} ${(critL.initCd * 100).toFixed(1)}%`];
    if (Math.abs(critL.selfCd || 0) > 1e-4) cdParts.push(`自身/额外 +${(critL.selfCd * 100).toFixed(1)}%`);
    if (Math.abs(critL.setCd || 0) > 1e-4) cdParts.push(`4件套 +${(critL.setCd * 100).toFixed(1)}%`);
    if (Math.abs(critL.wepCd || 0) > 1e-4) cdParts.push(`音擎 +${(critL.wepCd * 100).toFixed(1)}%`);
    if (Math.abs(critL.teamCd || 0) > 1e-4) cdParts.push(`队友 +${(critL.teamCd * 100).toFixed(1)}%`);
    if (Math.abs(critL.stageCd || 0) > 1e-4) cdParts.push(`场地 +${(critL.stageCd * 100).toFixed(1)}%`);

    stat2Title = `局内暴击 ${(critL.totalCr * 100).toFixed(1)}%（已含队友与场地增益）：${crParts.join(" · ")}；${cdLabel} ${(critL.totalCd * 100).toFixed(1)}%：${cdParts.join(" · ")}`;
  }

  const wepSubShort = curWep
    ? curWep.sn === "Anomaly Proficiency"
      ? `精通+${Math.round(curWep.sv || 0)}`
      : `${SN_ZH[curWep.sn] || curWep.sn}+${((curWep.sv || 0) * 100).toFixed(0)}%`
    : "";

  // Out-of-combat Character Detail Panel ("局外面板")
  const os = st?.outSheet || {
    hp: st?.init_hp || ch.hp,
    atk: st?.init_atk || ch.atk,
    def: st?.init_def || ch.def,
    cr: st?.init_cr || ch.cr,
    cd: st?.init_cd || ch.cd,
    scd: ch.scd || 0,
    pen: st?.init_pen || ch.pen,
    penFlat: st?.s_pen_flat || 0,
    ap: st?.init_ap || ch.ap,
    am: st?.init_am || ch.am,
    imp: st?.init_imp || ch.imp,
    er: st?.init_er || ch.er,
    elemBonus: st?.m_elem || 0,
    sheer: Math.floor(0.1 * (st?.init_hp || ch.hp)) + Math.floor(0.3 * (st?.init_atk || ch.atk))
  };
  const sheetOpen = Boolean(appStore.state.slotSheetOpen?.[slotIdx]);
  const isHpScaler = ch.id === "1661" || ch.id === "1451" || ch.id === "1341";
  const isErAnom = ch.id === "1651" || ch.id === "1561";
  const sheetSummaryText =
    ch.wt === "Armorer"
      ? `防御 ${fmtNum(os.def)} · 暴击 ${(os.cr * 100).toFixed(1)}% · 暴伤 ${(os.cd * 100).toFixed(0)}%`
      : ch.wt === "Rupture"
      ? `生命 ${fmtNum(os.hp)} · 贯穿 ${fmtNum(os.sheer)} · 暴击 ${(os.cr * 100).toFixed(1)}%`
      : isHpScaler
      ? `生命 ${fmtNum(os.hp)} · 暴击 ${(os.cr * 100).toFixed(1)}% · 回能 ${os.er.toFixed(2)}`
      : ch.wt === "Anomaly" && ch.id !== "1091"
      ? isErAnom
        ? `攻击 ${fmtNum(os.atk)} · 精通 ${Math.round(os.ap)} · 回能 ${os.er.toFixed(2)}`
        : `攻击 ${fmtNum(os.atk)} · 精通 ${Math.round(os.ap)} · 掌控 ${Math.round(os.am)}`
      : ch.id === "1621"
      ? `攻击 ${fmtNum(os.atk)} · 暴击 ${(os.cr * 100).toFixed(1)}% · 回能 ${os.er.toFixed(2)}`
      : ch.wt === "Stun"
      ? `攻击 ${fmtNum(os.atk)} · 暴击 ${(os.cr * 100).toFixed(1)}% · 冲击 ${Math.round(os.imp)}`
      : ch.id === "1211"
      ? `攻击 ${fmtNum(os.atk)} · 穿透 ${(os.pen * 100).toFixed(1)}% · 回能 ${os.er.toFixed(2)}`
      : ch.id === "1411"
      ? `攻击 ${fmtNum(os.atk)} · 掌控 ${Math.round(os.am)} · 回能 ${os.er.toFixed(2)}`
      : ch.wt === "Support"
      ? `攻击 ${fmtNum(os.atk)} · 暴击 ${(os.cr * 100).toFixed(1)}% · 回能 ${os.er.toFixed(2)}`
      : `攻击 ${fmtNum(os.atk)} · 暴击 ${(os.cr * 100).toFixed(1)}% · 暴伤 ${(os.cd * 100).toFixed(0)}%`;

  const keyStats = new Set<string>(
    ch.wt === "Armorer"
      ? ["def", "cr", "scd", "elem"]
      : ch.wt === "Rupture"
      ? ["hp", "sheer", "cr", "cd"]
      : isHpScaler
      ? ["hp", "er"]
      : ch.wt === "Anomaly" && ch.id !== "1091"
      ? isErAnom
        ? ["atk", "ap", "am", "er"]
        : ["atk", "ap", "am"]
      : ch.wt === "Stun"
      ? ch.id === "1621"
        ? ["cr", "er", "imp"]
        : ["atk", "cr", "imp"]
      : ch.id === "1211"
      ? ["pen", "er"]
      : ch.id === "1411"
      ? ["atk", "am"]
      : ch.wt === "Support"
      ? ["atk", "er"]
      : ["atk", "cr", "cd"]
  );
  const sheetRows: Array<{ id: string; k: string; v: string }> = [
    { id: "hp", k: "生命值", v: fmtNum(os.hp) },
    { id: "atk", k: "攻击力", v: fmtNum(os.atk) },
    { id: "def", k: "防御力", v: fmtNum(os.def) },
    { id: "imp", k: "冲击力", v: String(Math.round(os.imp)) },
    { id: "cr", k: "暴击率", v: `${(os.cr * 100).toFixed(1)}%` },
    { id: "cd", k: "暴击伤害", v: `${(os.cd * 100).toFixed(1)}%` }
  ];
  if (ch.wt === "Armorer") {
    sheetRows.push({ id: "scd", k: "锐暴伤害", v: `${((os.scd || 1.5) * 100).toFixed(1)}%` });
  }
  if (ch.wt === "Rupture") {
    sheetRows.push({ id: "sheer", k: "贯穿力", v: fmtNum(os.sheer) });
  }
  sheetRows.push(
    { id: "am", k: "异常掌控", v: String(Math.round(os.am)) },
    { id: "ap", k: "异常精通", v: String(Math.round(os.ap)) },
    { id: "pen", k: "穿透率", v: `${(os.pen * 100).toFixed(1)}%` },
    { id: "penFlat", k: "穿透值", v: String(Math.round(os.penFlat)) },
    { id: "er", k: "能量自动回复", v: os.er.toFixed(2) },
    { id: "elem", k: `${ch.e}伤加成`, v: `${(os.elemBonus * 100).toFixed(1)}%` }
  );

  const modePillMeta =
    bm === "pieces"
      ? { cls: "is-pieces", label: sl.enkaSourceUid ? "UID实盘" : "逐盘精调" }
      : bm === "panel"
      ? { cls: "is-panel", label: "面板直填" }
      : { cls: "is-auto", label: "自动最优" };
  const expertOv = countSlotExpertOverrides(sl);
  const mobileKpiOpen = Boolean(slotMobileKpiOpen[slotIdx]);
  const inlineMainDisabled = bm === "panel";
  const inlineMainsPinned = bm === "auto" && sl.discAuto === false;
  const mobileChipSummary = `${DISC_MAIN_ZH[d4Main] || d4Main}/${DISC_MAIN_ZH[d5Main] || d5Main}/${DISC_MAIN_ZH[d6Main] || d6Main} · ${stat1Val} · ${((sr?.dpsShare || 0) * 100).toFixed(0)}%${critReqDisp ? ` · ${critReqDisp.status}` : ""}`;

  return `
    <div class="slot-card" style="--slot-elem:${elemHex};" data-morph-key="slot-${slotIdx}">
      <div class="slot-hero-banner ${fullArtUrl ? "has-art" : ""}" data-morph-key="hero">
        ${
          fullArtUrl
            ? `<div class="slot-portrait-wrap" data-no-i18n="1"><img class="slot-portrait-img" style="${getAgentPortraitStyleAttr(ch.id)}" src="${escHtml(fullArtUrl)}" alt="${escHtml(ch.n)}" loading="eager" decoding="async" referrerpolicy="no-referrer" ${splashUrl && splashUrl !== fullArtUrl ? `data-alt-src="${escHtml(splashUrl)}"` : ""} onerror="if(this.dataset.altSrc){this.src=this.dataset.altSrc;this.removeAttribute('data-alt-src');this.classList.add('is-bust');}else{this.parentElement.style.display='none';this.closest('.slot-hero-banner').classList.remove('has-art');}"></div>`
            : ""
        }
        <div class="slot-banner-top">
          <div class="slot-meta-pills">
            <span class="slot-pos-tag" data-no-i18n>0${slotIdx + 1}</span>
            <span class="slot-rank-pill rank-${ch.r}" data-no-i18n>${ch.r}</span>
            <span class="slot-role-meta"><span class="elem-dot elem-${ch.eb}"></span>${escHtml(ch.e)} · ${escHtml(ch.p)}</span>
            <span class="slot-mode-pill ${modePillMeta.cls}">${modePillMeta.label}</span>
            <span class="aa-dot-tag ${sr?.aa?.active ? "on" : "off"}">${sr?.aa?.active ? "● 额外能力激活" : "○ 额外能力未满"}</span>
          </div>
          <button type="button" class="slot-close-btn" data-slot-remove="${slotIdx}" aria-label="卸下 ${slotIdx + 1}号位" title="卸下此槽位">×</button>
        </div>

        <div class="slot-banner-mid">
          <button type="button" class="slot-agent-switch" data-slot-char-open="${slotIdx}" title="点击搜索并更换本槽位代理人" aria-label="更换角色">
            ${renderAgentAvatar(ch.id, ch.n, ch.eb, "av-sm")}
            <span class="slot-agent-title">${escHtml(ch.n)}</span>
            <span class="slot-switch-caret">更换 ▾</span>
          </button>
          <button type="button" class="slot-inline-btn ${sheetOpen ? "primary" : ""}" data-slot-sheet-toggle="${slotIdx}" aria-expanded="${sheetOpen ? "true" : "false"}" title="展开/收起游戏内角色详情页「局外面板」全12项属性 (${escHtml(sheetSummaryText)})">${sheetOpen ? "收起详表" : "展开面板"}</button>
          <button type="button" class="slot-inline-btn" data-ws-edit-char="${escHtml(ch.id)}" title="在工坊修改此角色底层公式">工坊</button>
          ${hasVaultRec ? `<button type="button" class="slot-inline-btn primary" data-slot-load-vault="${slotIdx}" title="套用练度柜已同步的真实影画/音擎/6张驱动盘">展柜实盘</button>` : ""}
          ${enkaVault.discPool.length > 0 && bm !== "pieces" ? `<button type="button" class="slot-inline-btn" data-slot-pool-opt="${slotIdx}" title="从本地驱动盘池用 Web Worker 后台配出最强6盘">盘库寻优</button>` : ""}
        </div>

        <div class="slot-banner-bot">
          <div class="mindscape-strip" role="group" aria-label="影画阶数 M0-M6">
            <button type="button" class="m-zero-tag ${sl.m === 0 ? "active" : ""}" aria-pressed="${sl.m === 0}" data-slot-mpip="${slotIdx}:0" title="切换至影画 M0 (本体)" data-no-i18n>M0</button>
            <div class="m-pips">
              ${[1, 2, 3, 4, 5, 6]
                .map(
                  (lv) =>
                    `<button type="button" class="m-pip ${sl.m >= lv ? "lit" : ""} ${sl.m === lv ? "cur" : ""}" aria-pressed="${sl.m === lv}" data-slot-mpip="${slotIdx}:${lv}" title="影画 M${lv} (再次点击归零)" data-no-i18n>${lv}</button>`
                )
                .join("")}
            </div>
          </div>

          <div class="build-grade-stamp grade-${rating.grade}" title="驱动盘有效词条综合评级 (${rating.effRolls.toFixed(1)} 有效词条)">
            <span class="bgs-tier" data-no-i18n>${rating.grade}</span>
            <span class="bgs-rolls mono">${rating.effRolls.toFixed(1)}词</span>
          </div>
        </div>
      </div>

      ${
        sheetOpen
          ? `
        <div class="slot-sheet-bar open" data-morph-key="sheet">
          <div class="slot-sheet-drawer">
            <div class="slot-sheet-grid">
              ${sheetRows
                .map(
                  (row) => `
                <div class="slot-sheet-row ${keyStats.has(row.id) ? "key" : ""}">
                  <span class="slot-sheet-k">${escHtml(row.k)}</span>
                  <span class="slot-sheet-v mono">${escHtml(row.v)}</span>
                </div>
              `
                )
                .join("")}
            </div>
            <div class="slot-sheet-foot">
              <span class="slot-sheet-note">${ch.wt === "Armorer" ? "口径：Lv.+核心(含暴伤×0.35转暴击)+音擎副词条+2件套+1~6号盘（不含音擎被动/进战特效与队友拐）" : "口径：Lv.+核心+音擎副词条+2件套+1~6号盘（不含进战转模/被动与队友拐）"}</span>
            </div>
          </div>
        </div>
      `
          : ""
      }

      <button type="button" class="slot-mobile-kpi-chip" data-morph-key="mob-kpi" data-slot-mobile-kpi="${slotIdx}" aria-expanded="${mobileKpiOpen ? "true" : "false"}">
        <span class="slot-mobile-kpi-txt mono">${escHtml(mobileChipSummary)}</span>
        <span class="slot-mobile-kpi-caret" aria-hidden="true">${mobileKpiOpen ? "▴" : "▾"}</span>
      </button>

      <div class="slot-kpi-disc-block ${mobileKpiOpen ? "is-mobile-open" : ""}" data-morph-key="kpi-disc">
        <div class="slot-stat-strip">
          <div class="slot-stat-cell" title="${escHtml(stat1Title)}">
            <span class="slot-stat-k">${stat1Label}</span>
            <span class="slot-stat-v">${stat1Val}</span>
          </div>
          <div class="slot-stat-cell" title="${escHtml(stat2Title)}">
            <span class="slot-stat-k">${stat2Label}</span>
            <span class="slot-stat-v">${stat2Val}</span>
          </div>
          <div class="slot-stat-cell">
            <span class="slot-stat-k">期望贡献</span>
            <span class="slot-stat-v">${fmtNum(sr?.weightedDmg)}</span>
          </div>
          <div class="slot-stat-cell">
            <span class="slot-stat-k">全队占比</span>
            <span class="slot-stat-v accent" data-no-i18n>${((sr?.dpsShare || 0) * 100).toFixed(1)}%</span>
          </div>
        </div>

        <div class="slot-inline-mains" role="group" aria-label="4/5/6号驱动盘主词条速切">
          <label class="slot-inline-main-cell" title="${inlineMainDisabled ? "面板直填模式下主词条由自定义面板决定" : "1键切换 [4] 号盘主词条（自动固定主词条用于即刻对比）"}">
            <span class="slot-inline-main-idx mono" data-no-i18n>04</span>
            <select data-slot-inline-main="${slotIdx}:d4" aria-label="4号盘主词条" ${inlineMainDisabled ? "disabled" : ""}>
              ${DISC_SLOT4_MAINS.map((m) => `<option value="${m}" ${d4Main === m ? "selected" : ""}>${DISC_MAIN_ZH[m] || m}</option>`).join("")}
            </select>
          </label>
          <label class="slot-inline-main-cell" title="${inlineMainDisabled ? "面板直填模式下主词条由自定义面板决定" : "1键切换 [5] 号盘主词条（属伤 / 穿透 / 攻击% / 生命% 即刻对比）"}">
            <span class="slot-inline-main-idx mono" data-no-i18n>05</span>
            <select data-slot-inline-main="${slotIdx}:d5" aria-label="5号盘主词条" ${inlineMainDisabled ? "disabled" : ""}>
              ${DISC_SLOT5_MAINS.map((m) => `<option value="${m}" ${d5Main === m ? "selected" : ""}>${DISC_MAIN_ZH[m] || m}</option>`).join("")}
            </select>
          </label>
          <label class="slot-inline-main-cell" title="${inlineMainDisabled ? "面板直填模式下主词条由自定义面板决定" : "1键切换 [6] 号盘主词条"}">
            <span class="slot-inline-main-idx mono" data-no-i18n>06</span>
            <select data-slot-inline-main="${slotIdx}:d6" aria-label="6号盘主词条" ${inlineMainDisabled ? "disabled" : ""}>
              ${DISC_SLOT6_MAINS.map((m) => `<option value="${m}" ${d6Main === m ? "selected" : ""}>${DISC_MAIN_ZH[m] || m}</option>`).join("")}
            </select>
          </label>
          ${
            inlineMainsPinned
              ? `<button type="button" class="slot-mains-auto-btn" data-slot-mains-auto="${slotIdx}" title="当前已手动固定[4][5][6]主词条，点击恢复自动寻优">恢复自动主词条</button>`
              : ""
          }
        </div>

        ${
          critReqDisp
            ? `
          <div class="slot-crit-strip ${critReqDisp.cls}" title="${escHtml(critReqDisp.tooltip)}">
            <span class="slot-crit-tag">满暴词条</span>
            <span class="slot-crit-text mono">${escHtml(critReqDisp.text)}</span>
            <span class="slot-crit-status mono">${escHtml(critReqDisp.status)}</span>
          </div>
        `
            : ""
        }
      </div>

      <div class="slot-equip-deck" data-morph-key="equip">
        <div class="equip-wep-socket">
          <button type="button" class="wep-picker-thumb-btn" data-slot-wep-open="${slotIdx}" title="点击搜索并更换装备音擎（支持头像/专武/稀有度/职业筛选）" aria-label="更换 ${slotIdx + 1}号位音擎">
            ${renderWeaponThumb(curWep?.id, curWep?.n || "音擎", curWep?.r || "S", "wep-lg")}
          </button>
          <div class="equip-wep-main">
            <div class="equip-wep-head">
              <button type="button" class="wep-picker-trigger socket-picker" data-slot-wep-open="${slotIdx}" title="点击打开音擎图鉴搜索并更换音擎" aria-label="装备音擎">
                <span class="socket-wep-title">[${curWep?.r || "S"}${curWep?.id === ch.sig ? "·专" : ""}] ${escHtml(curWep?.n || sl.wid)}</span>
                <span class="socket-caret" data-no-i18n>▾</span>
              </button>
              <button type="button" class="socket-mini-btn" data-ws-edit-wep="${escHtml(sl.wid)}" title="在工坊精改音擎词条">精改</button>
            </div>
            <div class="equip-wep-sub">
              <div class="overclock-stars" role="group" aria-label="音擎精炼星级">
                ${[1, 2, 3, 4, 5]
                  .map(
                    (r) =>
                      `<button type="button" class="oc-star ${(sl.ref || 1) >= r ? "lit" : ""}" aria-pressed="${(sl.ref || 1) === r}" data-slot-refpip="${slotIdx}:${r}" title="音擎精炼 R${r} 星" data-no-i18n>★</button>`
                  )
                  .join("")}
                <span class="oc-label mono" data-no-i18n>R${sl.ref || 1}</span>
              </div>
              <span class="wep-stat-chip mono">${curWep?.bdef && !curWep?.batk ? `基防${curWep.bdef}` : `基础${curWep?.batk || 0}`}${wepSubShort ? ` · ${escHtml(wepSubShort)}` : ""}</span>
            </div>
            ${(() => {
              const eff = st?.eff;
              const anomCtx = sim?.ctx?.anomCtx;
              const pills: Array<{ cls: string; text: string; tip: string }> = [];
              if (eff?.cross) {
                pills.push({
                  cls: "is-warn",
                  text: "⚠ 跨职业 · 特效未生效",
                  tip: "当前音擎与代理人特性不符，仅白值与副属性生效（可在下方高阶调参中强开特效测试）"
                });
              } else {
                if (eff?.dupAuraSuppressed) {
                  const ownerCid = sim?.ctx?.teamWepAuraOwnerByWid?.[sl.wid]?.cid;
                  const ownerName = ownerCid && CHAR_MAP[ownerCid]?.n;
                  pills.push({
                    cls: "is-danger",
                    text: ownerName ? `⚠ 光环撞车 · 仅${ownerName}生效` : "⚠ 光环撞车 · 未叠加",
                    tip: "同名团队被动全队仅生效最强一席；点击「自动寻优」或顶部「一键寻优」可自动分流"
                  });
                }
                if ((sl.wepUptime ?? 1) < 0.999) {
                  pills.push({
                    cls: "is-warn",
                    text: `覆盖率 ${Math.round((sl.wepUptime ?? 1) * 100)}%`,
                    tip: "已在高阶调参中手动调整音擎特效覆盖率"
                  });
                }
                if (sl.wid === "13008" && anomCtx?.geminiAvgStacks != null) {
                  pills.push({
                    cls: "is-info",
                    text: `双生均 ${anomCtx.geminiAvgStacks.toFixed(1)} 层`,
                    tip: "基于当前全队异常积蓄效率与失衡重置周期实时推演的双生泣星平均层数"
                  });
                } else if (["13009", "13015", "13018"].includes(sl.wid) && anomCtx?.anyAnomalyUptime != null) {
                  pills.push({
                    cls: "is-info",
                    text: `异常覆盖 ${Math.round(anomCtx.anyAnomalyUptime * 100)}%`,
                    tip: "基于当前全队异常积蓄与敌方异常阈值实时推演的异常态覆盖率"
                  });
                }
                if (sl.wid === "14002" && (sim?.ctx?.enemyElemResByElem?.[ch.eb] ?? 0) > -0.15) {
                  pills.push({
                    cls: "is-warn",
                    text: "无属性弱点 · 暴击未触发",
                    tip: "逍遥游球团队暴击被动仅在克制敌方弱点（抗性≤-15%）时触发"
                  });
                }
                if (sl.wid === "14143" && !ch.prof?.has_ether_veil) {
                  pills.push({
                    cls: "is-warn",
                    text: "无以太帷幕 · 增暴未触发",
                    tip: "白云栖霞的增伤与暴伤被动仅装备者自身开启以太帷幕时触发"
                  });
                }
                if (sl.wid === "14116" && !(sim?.slotResults || []).some((x: any) => x.ch?.eb === "Ice" || x.ch?.eb === "Fire")) {
                  pills.push({
                    cls: "is-warn",
                    text: "无冰/火队友 · 暴伤未触发",
                    tip: "焰心桂冠的团队暴伤被动仅对冰/火属性伤害生效"
                  });
                }
              }
              if (pills.length === 0) return "";
              return `<div class="equip-wep-status">${pills
                .map((p) => `<span class="wep-pill ${p.cls}" title="${escHtml(p.tip)}">${escHtml(p.text)}</span>`)
                .join("")}</div>`;
            })()}
            <div class="equip-wep-opt-bar">
              <label class="wep-opt-chk ${getOptFourStarOnly() ? "is-checked" : ""}" title="勾选后仅在四星(A级)满精音擎中寻优；不勾选则在全部音擎(S+A)中寻优">
                <input type="checkbox" data-slot-wep-4star="${slotIdx}" ${getOptFourStarOnly() ? "checked" : ""} ${slotWepOptBusy.has(slotIdx) ? "disabled" : ""}>
                <span>仅四星(A级)寻优</span>
              </label>
              <button type="button" class="socket-mini-btn is-opt" data-slot-opt-wep="${slotIdx}" ${slotWepOptBusy.has(slotIdx) ? "disabled" : ""} title="${escHtml(getSlotWepOptTipZh(getOptFourStarOnly()))}">${getSlotWepOptLabelZh(slotWepOptBusy.has(slotIdx), getOptFourStarOnly())}</button>
            </div>
          </div>
        </div>

        <div class="equip-suits-grid">
          <label class="equip-suit-cell ${bm === "pieces" ? "locked" : ""}" title="${bm === "pieces" ? "逐盘精调模式下由 1-6 号盘自动统计激活套装" : "点击更换 4 件套驱动盘"}">
            ${renderDiscVinyl(curFourId, curFourObj?.name || curFourId, "disc-md")}
            <div class="suit-cell-copy">
              <span class="suit-count-tag" data-no-i18n>4PC</span>
              <span class="suit-cell-name">${escHtml(curFourObj?.name || curFourId)} ${bm === "pieces" ? "" : "▾"}</span>
            </div>
            <select class="overlay-native-select" data-slot-fourpc="${slotIdx}" ${bm === "pieces" ? "disabled" : ""} aria-label="4件套驱动盘">
              ${setList.map(s => `<option value="${escHtml(s.id)}" ${curFourId === s.id ? "selected" : ""}>${escHtml(s.name)}</option>`).join("")}
            </select>
          </label>

          <label class="equip-suit-cell ${bm === "pieces" ? "locked" : ""}" title="${bm === "pieces" ? "逐盘精调模式下由 1-6 号盘自动统计激活套装" : "点击更换 2 件套驱动盘"}">
            ${renderDiscVinyl(curTwoId, curTwoObj?.name || curTwoId, "disc-md")}
            <div class="suit-cell-copy">
              <span class="suit-count-tag two" data-no-i18n>2PC</span>
              <span class="suit-cell-name">${escHtml(curTwoObj?.name || curTwoId)} ${bm === "pieces" ? "" : "▾"}</span>
            </div>
            <select class="overlay-native-select" data-slot-twopc="${slotIdx}" ${bm === "pieces" ? "disabled" : ""} aria-label="2件套驱动盘">
              ${set2List.map(s => `<option value="${escHtml(s.id)}" ${curTwoId === s.id ? "selected" : ""}>${escHtml(s.name)}</option>`).join("")}
            </select>
          </label>
        </div>
      </div>

      <div class="slot-divider-sec">
        <details class="slot-tune-drawer" data-slot-tune="${slotIdx}" ${tuneOpen ? "open" : ""}>
          <summary class="slot-tune-summary">
            <span class="slot-tune-title">${bm === "pieces" ? "逐盘精调" : bm === "panel" ? "局外面板直填" : "词条寻优与边际收益"}</span>
            <span class="slot-tune-meta mono">
              ${bm === "auto" ? `${sl.rolls ?? 28}词 · ${escHtml(fmtDiscZh(sr?.bestDisc))}` : bm === "pieces" ? `6盘精调 · ${rating.effRolls.toFixed(1)}词` : "自定义面板"}
            </span>
          </summary>
          <div class="slot-tune-body">
            ${
              subGains.length > 0
                ? `
              <div class="sub-gain-strip" title="基于当前队伍与Buff环境，新增 +1 条S级副词条带来的边际提升比例">
                <div class="sub-gain-head">
                  <span>+1 词条边际收益优先级</span>
                  <span class="mono muted">${subGains[0]?.useSelf ? "个人伤害口径" : "全队实轴口径"}</span>
                </div>
                <div class="sub-gain-grid">
                  ${subGains
                    .map(
                      (g, gi) => `
                    <div class="sub-gain-item ${gi === 0 ? "top" : ""}">
                      <div class="sub-gain-row">
                        <span class="sub-gain-lbl">${escHtml(g.label)}</span>
                        <span class="sub-gain-val mono" data-no-i18n>+${g.pct.toFixed(2)}%</span>
                      </div>
                      <div class="sub-gain-track"><div class="sub-gain-fill" style="width:${g.barPct.toFixed(1)}%;"></div></div>
                    </div>
                  `
                    )
                    .join("")}
                </div>
              </div>
            `
                : ""
            }

            <div class="bm-tabs" role="tablist" aria-label="配盘模式">
              <button type="button" role="tab" aria-selected="${bm === "auto"}" class="bm-tab ${bm === "auto" ? "active" : ""}" data-slot-bm="${slotIdx}:auto">自动毕业寻优</button>
              <button type="button" role="tab" aria-selected="${bm === "pieces"}" class="bm-tab ${bm === "pieces" ? "active" : ""}" data-slot-bm="${slotIdx}:pieces">1-6号逐盘精调</button>
              <button type="button" role="tab" aria-selected="${bm === "panel"}" class="bm-tab ${bm === "panel" ? "active" : ""}" data-slot-bm="${slotIdx}:panel">局外面板直填</button>
            </div>

            ${buildModePanelHtml}
          </div>
        </details>
      </div>

      <details class="slot-adv" data-morph-key="adv" data-slot-adv-drawer="${slotIdx}" ${advOpen ? "open" : ""}>
        <summary class="slot-adv-summary">
          <span>展开高阶调参 (等级/核心技/动作占比/覆盖率/额外Buff注入)</span>
          ${expertOv.count > 0 ? `<span class="slot-adv-count" title="${escHtml(expertOv.tags.join(" · "))}">已覆写 ${expertOv.count} 项</span>` : ""}
        </summary>
        <div class="slot-adv-body">
          ${
            expertOv.count > 0
              ? `<div class="slot-adv-reset-bar" data-morph-key="adv-reset">
                  <span class="muted mono" style="font-size:11px;">已覆写：${escHtml(expertOv.tags.join(" · "))}</span>
                  <button type="button" class="btn btn-xs btn-tonal" data-slot-adv-reset="${slotIdx}">恢复高阶默认</button>
                </div>`
              : ""
          }
          <div class="ws-grid-4" data-morph-key="adv-grid">
            <label class="ws-field"><span>角色等级(1~60)</span><input type="number" min="1" max="60" value="${sl.agentLv ?? 60}" data-slot-adv="${slotIdx}:agentLv"></label>
            <label class="ws-field"><span>技能基础Lv(1~12)</span><input type="number" min="1" max="12" value="${sl.skillLv ?? 12}" data-slot-adv="${slotIdx}:skillLv"></label>
            <label class="ws-field"><span>核心技(0~F)</span>
              <select data-slot-adv="${slotIdx}:coreLv">${CORE_LABELS.map((lb, ci) => `<option value="${ci}" ${(sl.coreLv ?? 6) === ci ? "selected" : ""}>${lb}</option>`).join("")}</select>
            </label>
            <label class="ws-field"><span>音擎等级(1~60)</span><input type="number" min="1" max="60" value="${sl.wepLv ?? 60}" data-slot-adv="${slotIdx}:wepLv"></label>
            <label class="ws-field"><span>拐力覆盖率%</span><input type="number" min="20" max="100" step="5" value="${Math.round((sl.uptime ?? 1) * 100)}" data-slot-pct="${slotIdx}:uptime"></label>
            <label class="ws-field"><span>4件套覆盖率%</span><input type="number" min="0" max="100" step="5" value="${Math.round((sl.fourPcUptime ?? 1) * 100)}" data-slot-pct="${slotIdx}:fourPcUptime"></label>
            <label class="ws-field"><span>音擎特效覆盖%</span><input type="number" min="0" max="100" step="5" value="${Math.round((sl.wepUptime ?? 1) * 100)}" data-slot-pct="${slotIdx}:wepUptime"></label>
            <label class="ws-field"><span>额外能力状态</span>
              <select data-slot-str="${slotIdx}:aaMode">
                <option value="auto" ${sl.aaMode === "auto" ? "selected" : ""}>自动组队判定</option>
                <option value="on" ${sl.aaMode === "on" ? "selected" : ""}>强制点亮</option>
                <option value="off" ${sl.aaMode === "off" ? "selected" : ""}>强制关闭</option>
              </select>
            </label>
            <label class="ws-field"><span>轮换动作权重</span>
              <input type="number" step="0.05" min="0" max="2.5" value="${Number((sl.weightMode === "manual" ? sl.weight : (sr?.rotWeight || 1)).toFixed(2))}" data-slot-weight="${slotIdx}">
            </label>
            <label class="ws-field"><span>个人总倍率乘算</span><input type="number" step="0.05" min="0.2" max="3.0" value="${sl.mvMult ?? 1.0}" data-slot-adv="${slotIdx}:mvMult"></label>
            <label class="ws-field"><span>单属性词条上限</span><input type="number" min="4" max="36" value="${sl.subRollCap ?? 18}" data-slot-adv="${slotIdx}:subRollCap"></label>
            <label class="ws-field"><span>跨职业解锁音擎</span>
              <select data-slot-bool="${slotIdx}:allowCrossWep"><option value="0" ${!sl.allowCrossWep ? "selected" : ""}>遵循职业限制</option><option value="1" ${sl.allowCrossWep ? "selected" : ""}>强开特效测试</option></select>
            </label>
          </div>

          <div data-morph-key="adv-shares" style="margin-top:8px;padding-top:6px;border-top:1px dashed var(--border);">
            <div class="row" style="justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap;">
              <label class="chk-pill"><input type="checkbox" data-slot-csh-on="${slotIdx}" ${sl.customSharesEnabled ? "checked" : ""}> 手动覆写本槽位招式倍率占比% (普攻/闪反/强化E/连携/终结技)</label>
              ${(() => {
                if (!sl.customSharesEnabled) return "";
                const sum = Math.round(
                  (Number(cSh.basic) || 0) +
                    (Number(cSh.dash) || 0) +
                    (Number(cSh.ex) || 0) +
                    (Number(cSh.chain) || 0) +
                    (Number(cSh.ult) || 0) +
                    (Number(cSh.aftershock) || 0)
                );
                if (sum === 100) return `<span class="badge b-ok mono">总和 100%</span>`;
                return `<span class="row" style="gap:4px;"><span class="badge b-warn mono">当前总和 ${sum}% ≠ 100%（计算时自动归一化）</span><button type="button" class="btn btn-xs" data-slot-csh-norm="${slotIdx}">归一化为 100%</button></span>`;
              })()}
            </div>
            ${sl.customSharesEnabled ? `
              <div class="ws-grid-6">
                <label class="ws-field"><span>普攻%</span><input type="number" min="0" max="100" value="${cSh.basic}" data-slot-csh="${slotIdx}:basic"></label>
                <label class="ws-field"><span>闪反%</span><input type="number" min="0" max="100" value="${cSh.dash}" data-slot-csh="${slotIdx}:dash"></label>
                <label class="ws-field"><span>强化E%</span><input type="number" min="0" max="100" value="${cSh.ex}" data-slot-csh="${slotIdx}:ex"></label>
                <label class="ws-field"><span>连携%</span><input type="number" min="0" max="100" value="${cSh.chain}" data-slot-csh="${slotIdx}:chain"></label>
                <label class="ws-field"><span>大招%</span><input type="number" min="0" max="100" value="${cSh.ult}" data-slot-csh="${slotIdx}:ult"></label>
                <label class="ws-field"><span>追击%</span><input type="number" min="0" max="100" value="${cSh.aftershock}" data-slot-csh="${slotIdx}:aftershock"></label>
              </div>
            ` : ""}
          </div>

          <div data-morph-key="adv-extra" style="margin-top:8px;padding-top:6px;border-top:1px dashed var(--border);">
            <div style="font-size:11px;font-weight:700;margin-bottom:4px;">本槽位额外局内属性补正注入 (测试鸣徽/未实装拐/临时Buff，填0不生效)：</div>
            <div class="ws-grid-5">
              <label class="ws-field"><span>攻击%</span><input type="number" step="5" min="-100" max="500" value="${se.atk_pct || 0}" data-slot-extra="${slotIdx}:atk_pct"></label>
              <label class="ws-field"><span>固定攻击</span><input type="number" step="50" min="-2000" max="10000" value="${se.atk_flat || 0}" data-slot-extra="${slotIdx}:atk_flat"></label>
              <label class="ws-field"><span>暴击%</span><input type="number" step="5" min="-100" max="200" value="${se.cr || 0}" data-slot-extra="${slotIdx}:cr"></label>
              <label class="ws-field"><span>暴伤%</span><input type="number" step="10" min="-100" max="500" value="${se.cd || 0}" data-slot-extra="${slotIdx}:cd"></label>
              <label class="ws-field"><span>增伤%</span><input type="number" step="10" min="-100" max="500" value="${se.dmg || 0}" data-slot-extra="${slotIdx}:dmg"></label>
              <label class="ws-field"><span>减防%</span><input type="number" step="5" min="0" max="100" value="${se.def_shred || 0}" data-slot-extra="${slotIdx}:def_shred"></label>
              <label class="ws-field"><span>穿透%</span><input type="number" step="5" min="0" max="100" value="${se.pen || 0}" data-slot-extra="${slotIdx}:pen"></label>
              <label class="ws-field"><span>减抗%</span><input type="number" step="5" min="-100" max="100" value="${se.res_shred || 0}" data-slot-extra="${slotIdx}:res_shred"></label>
              <label class="ws-field"><span>精通+</span><input type="number" step="20" min="-500" max="2000" value="${se.ap || 0}" data-slot-extra="${slotIdx}:ap"></label>
              <label class="ws-field"><span>终乘%</span><input type="number" step="5" min="-80" max="300" value="${se.final_mult || 0}" data-slot-extra="${slotIdx}:final_mult"></label>
            </div>
          </div>
        </div>
      </details>
    </div>
  `;
}

function bindSlotCardEvents(grid: HTMLElement) {
  if (grid.dataset.delegatedBound === "1") return;
  grid.dataset.delegatedBound = "1";

  const PANEL_BOUNDS: Record<string, [number, number, number]> = {
    hp: [100, 100000, 10000],
    atk: [100, 30000, 2500],
    def: [50, 20000, 800],
    cr: [0, 200, 50],
    cd: [50, 600, 120],
    elemBonus: [0, 300, 30],
    penRatio: [0, 100, 0],
    penFlat: [0, 2000, 0],
    ap: [0, 2000, 120],
    am: [0, 1000, 100],
    imp: [0, 1000, 100],
    er: [0, 20, 1.2]
  };
  const ADV_BOUNDS: Record<string, [number, number, number, boolean]> = {
    agentLv: [1, 60, 60, true],
    skillLv: [1, 12, 12, true],
    coreLv: [0, 6, 6, true],
    wepLv: [1, 60, 60, true],
    mvMult: [0.2, 3.0, 1.0, false],
    subRollCap: [4, 36, 18, true]
  };
  const EXTRA_BOUNDS: Record<string, [number, number]> = {
    atk_pct: [-100, 500],
    atk_flat: [-2000, 10000],
    cr: [-100, 200],
    cd: [-100, 500],
    dmg: [-100, 500],
    def_shred: [0, 100],
    pen: [0, 100],
    res_shred: [-100, 100],
    ap: [-500, 2000],
    final_mult: [-80, 300]
  };

  grid.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    const sim = appStore.lastSimResult;

    const sheetBtn = target.closest<HTMLButtonElement>("[data-slot-sheet-toggle]");
    if (sheetBtn) {
      const idx = Number(sheetBtn.dataset.slotSheetToggle);
      const cur = Array.isArray(appStore.state.slotSheetOpen) ? [...appStore.state.slotSheetOpen] : [false, false, false];
      cur[idx] = !cur[idx];
      appStore.state.slotSheetOpen = [Boolean(cur[0]), Boolean(cur[1]), Boolean(cur[2])];
      scheduleSaveWorkspace(150);
      refreshSingleSlotCardOnly(idx);
      return;
    }

    const mobKpiBtn = target.closest<HTMLButtonElement>("[data-slot-mobile-kpi]");
    if (mobKpiBtn) {
      const idx = Number(mobKpiBtn.dataset.slotMobileKpi);
      if (idx >= 0 && idx < 3) {
        slotMobileKpiOpen[idx] = !slotMobileKpiOpen[idx];
        refreshSingleSlotCardOnly(idx);
      }
      return;
    }

    const mainsAutoBtn = target.closest<HTMLButtonElement>("[data-slot-mains-auto]");
    if (mainsAutoBtn) {
      const idx = Number(mainsAutoBtn.dataset.slotMainsAuto);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      pushUndoSnapshot(`恢复 ${idx + 1}号位 自动主词条`);
      sl.discAuto = true;
      refreshAllUI();
      return;
    }

    const advResetBtn = target.closest<HTMLButtonElement>("[data-slot-adv-reset]");
    if (advResetBtn) {
      const idx = Number(advResetBtn.dataset.slotAdvReset);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      pushUndoSnapshot(`恢复 ${idx + 1}号位 高阶默认参数`);
      resetSlotExpertOverrides(sl);
      refreshAllUI();
      showUndoableToast(`✓ 已恢复 ${idx + 1}号位高阶调参至默认值`);
      return;
    }

    const poolOptBtn = target.closest<HTMLElement>("[data-slot-pool-opt]");
    if (poolOptBtn) {
      void optimizeSlotFromVaultPool(Number(poolOptBtn.dataset.slotPoolOpt));
      return;
    }

    const loadVaultBtn = target.closest<HTMLElement>("[data-slot-load-vault]");
    if (loadVaultBtn) {
      const idx = Number(loadVaultBtn.dataset.slotLoadVault);
      const curCid = appStore.state.slots[idx]?.cid;
      const rec = curCid ? enkaVault.agents[curCid] : null;
      if (!rec) return;
      const slotCfg = syncedRecordToSlotConfig(rec, makeDefaultSlot);
      if (slotCfg) {
        pushUndoSnapshot(`套用展柜实盘：${CHAR_MAP[curCid!]?.n || curCid}`);
        appStore.state.slots[idx] = slotCfg;
        if (appStore.state.timelineDirty) {
          appStore.state.timelineStale = true;
          ensureTimelineInitialized(false);
        } else {
          ensureTimelineInitialized(true);
        }
        refreshAllUI();
        showUndoableToast(`✓ 已套用【${CHAR_MAP[curCid!]?.n || curCid}】展柜实盘配置`);
      }
      return;
    }

    const charOpenBtn = target.closest<HTMLButtonElement>("[data-slot-char-open]");
    if (charOpenBtn) {
      const idx = Number(charOpenBtn.dataset.slotCharOpen);
      const curCid = appStore.state.slots[idx]?.cid || null;
      const roleHint = idx === 0 ? "1号位 · 主力核心输出" : `${idx + 1}号位 · 副C / 击破 / 支援拐`;
      openAgentPickerModal({
        title: curCid ? `更换 ${idx + 1}号位代理人` : `选择 ${idx + 1}号位上阵代理人`,
        subtitle: roleHint,
        currentCid: curCid,
        slotIndex: idx,
        allowClear: Boolean(curCid),
        clearLabel: "清空此槽位",
        returnFocusEl: charOpenBtn,
        onSelect: (cid) => {
          runWithPreservedScroll(
            () => assignCharacterToSlot(idx, cid),
            { anchorEl: charOpenBtn.closest(".slot-card"), anchorSelector: `#sec03SlotGrid > .slot-card:nth-child(${idx + 1})`, lockEls: [grid] }
          );
        }
      });
      return;
    }

    const remBtn = target.closest<HTMLElement>("[data-slot-remove]");
    if (remBtn) {
      const idx = Number(remBtn.dataset.slotRemove);
      runWithPreservedScroll(
        () => assignCharacterToSlot(idx, null),
        { anchorEl: remBtn.closest(".slot-card"), anchorSelector: `#sec03SlotGrid > .slot-card:nth-child(${idx + 1})`, lockEls: [grid] }
      );
      return;
    }

    const editCharBtn = target.closest<HTMLElement>("[data-ws-edit-char]");
    if (editCharBtn) {
      openCustomWorkshop("chars", editCharBtn.dataset.wsEditChar);
      return;
    }

    const wepOpenBtn = target.closest<HTMLButtonElement>("[data-slot-wep-open]");
    if (wepOpenBtn) {
      const idx = Number(wepOpenBtn.dataset.slotWepOpen);
      const sl = appStore.state.slots[idx];
      const ch = sl?.cid ? CHAR_MAP[sl.cid] : null;
      if (!sl || !ch) return;
      openWeaponPickerModal({
        title: `更换 ${idx + 1}号位【${ch.n}】装备音擎`,
        subtitle: `${ch.p}特性 · 默认优先展示同职业与专属音擎`,
        currentWid: sl.wid,
        agentId: ch.id,
        agent: ch,
        specialty: ch.wt,
        allowCrossWep: Boolean(sl.allowCrossWep),
        returnFocusEl: wepOpenBtn,
        onSelect: (wid) => {
          const curSl = appStore.state.slots[idx];
          if (!curSl || !SC_WEPS[wid]) return;
          pushUndoSnapshot(`更换 ${idx + 1}号位音擎 → ${SC_WEPS[wid].n}`);
          curSl.wid = wid;
          curSl.ref = SC_WEPS[wid].r === "S" ? 1 : 5;
          refreshAllUI();
        }
      });
      return;
    }

    const editWepBtn = target.closest<HTMLElement>("[data-ws-edit-wep]");
    if (editWepBtn) {
      openCustomWorkshop("weps", editWepBtn.dataset.wsEditWep);
      return;
    }

    const optWepBtn = target.closest<HTMLButtonElement>("[data-slot-opt-wep]");
    if (optWepBtn) {
      void handleSlotWeaponOptimize(Number(optWepBtn.dataset.slotOptWep));
      return;
    }

    const mpipBtn = target.closest<HTMLButtonElement>("[data-slot-mpip]");
    if (mpipBtn) {
      const [idxStr, lvStr] = (mpipBtn.dataset.slotMpip || "0:0").split(":");
      const idx = Number(idxStr);
      const lv = Number(lvStr);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      sl.m = lv > 0 && sl.m === lv ? 0 : lv;
      refreshAllUI();
      return;
    }

    const refpipBtn = target.closest<HTMLButtonElement>("[data-slot-refpip]");
    if (refpipBtn) {
      const [idxStr, refStr] = (refpipBtn.dataset.slotRefpip || "0:1").split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl) return;
      sl.ref = Number(refStr);
      refreshAllUI();
      return;
    }

    const bmBtn = target.closest<HTMLElement>("[data-slot-bm]");
    if (bmBtn) {
      const [idxStr, mode] = (bmBtn.dataset.slotBm || "0:auto").split(":");
      const idx = Number(idxStr);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      const sr = sim?.slotResults?.find((r: any) => r.slotIdx === idx);
      if (mode === "pieces" && (!sl.pieces || sl.pieces.length !== 6)) {
        sl.pieces = buildDefaultSixPieces(CHAR_MAP[sl.cid], sl.fourPc, sl.twoPc, sr?.st?.d4 || "CR", sr?.st?.d5 || "ELEM", sr?.st?.d6 || "ATK%", sr?.bestSub || { CR: 10, CD: 10, "ATK%": 8 });
      }
      if (mode === "panel" && !sl.panel && sr?.st) {
        sl.panel = buildPanelFromSheet(sr.st, CHAR_MAP[sl.cid]);
      }
      sl.buildMode = mode as any;
      refreshAllUI();
      return;
    }

    const subModeBtn = target.closest<HTMLButtonElement>("[data-slot-submode]");
    if (subModeBtn) {
      const [idxStr, mode] = (subModeBtn.dataset.slotSubmode || "0:optimal").split(":");
      const idx = Number(idxStr);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      const sr = sim?.slotResults?.find((r: any) => r.slotIdx === idx);
      const nextMode = mode === "fast" || mode === "custom" ? mode : "optimal";
      sl.subAllocMode = nextMode;
      sl.subAuto = nextMode !== "custom";
      if (nextMode === "custom" && sr?.bestSub) {
        sl.sub = { ...sr.bestSub };
      }
      refreshAllUI();
      return;
    }

    const pieceTabBtn = target.closest<HTMLElement>("[data-piece-tab]");
    if (pieceTabBtn) {
      const [idxStr, pStr] = (pieceTabBtn.dataset.pieceTab || "0:0").split(":");
      const idx = Number(idxStr);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      const sr = sim?.slotResults?.find((r: any) => r.slotIdx === idx);
      if (!Array.isArray(sl.pieces) || sl.pieces.length !== 6) {
        sl.pieces = buildDefaultSixPieces(
          CHAR_MAP[sl.cid],
          sl.fourPc,
          sl.twoPc,
          sr?.st?.d4 || "CR",
          sr?.st?.d5 || "ELEM",
          sr?.st?.d6 || "ATK%",
          sr?.bestSub || { CR: 10, CD: 10, "ATK%": 8 }
        );
      }
      sl.buildMode = "pieces";
      sl.activePieceIdx = Number(pStr);
      const curTune = Array.isArray(appStore.state.slotTuneOpen) ? [...appStore.state.slotTuneOpen] : [false, false, false];
      curTune[idx] = true;
      appStore.state.slotTuneOpen = [Boolean(curTune[0]), Boolean(curTune[1]), Boolean(curTune[2])];
      refreshAllUI();
      return;
    }

    const pieceAutoBtn = target.closest<HTMLElement>("[data-piece-autofill]");
    if (pieceAutoBtn) {
      const idx = Number(pieceAutoBtn.dataset.pieceAutofill);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      const ch = CHAR_MAP[sl.cid];
      if (!ch) return;
      pushUndoSnapshot(`一键填充 ${ch.n} 6盘`);
      sl.pieces = buildDefaultSixPieces(ch, sl.fourPc, sl.twoPc, sl.d4 || "CR", sl.d5 || "ELEM", sl.d6 || "ATK%", { CR: 10, CD: 10, "ATK%": 8 });
      refreshAllUI();
      showUndoableToast(`✓ 已为 ${ch.n} 生成 6 张默认驱动盘`);
      return;
    }

    const panelSyncBtn = target.closest<HTMLElement>("[data-panel-sync]");
    if (panelSyncBtn) {
      const idx = Number(panelSyncBtn.dataset.panelSync);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      pushUndoSnapshot(`从自动配装同步 ${idx + 1}号位 面板`);
      const tempSlots = appStore.state.slots.map((s, j) => (j === idx && s ? { ...s, buildMode: "auto" as const } : s));
      const tempSim = simulateTeamV2(tempSlots, appStore.state.env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
      const sr = tempSim.slotResults.find((r: any) => r.slotIdx === idx);
      if (sr?.st) {
        sl.panel = buildPanelFromSheet(sr.st, CHAR_MAP[sl.cid]);
        refreshAllUI();
      }
      return;
    }

    const cshNormBtn = target.closest<HTMLButtonElement>("[data-slot-csh-norm]");
    if (cshNormBtn) {
      const idx = Number(cshNormBtn.dataset.slotCshNorm);
      const sl = appStore.state.slots[idx];
      if (!sl?.customShares) return;
      const keys = ["basic", "dash", "ex", "chain", "ult", "aftershock"] as const;
      const total = keys.reduce((acc, k) => acc + Math.max(0, Number(sl.customShares![k]) || 0), 0);
      if (total <= 0) {
        sl.customShares = { basic: 30, dash: 10, ex: 25, chain: 12, ult: 23, aftershock: 0 };
      } else {
        let remain = 100;
        let maxK: typeof keys[number] = "basic";
        let maxV = -1;
        keys.forEach((k) => {
          const val = Math.round((Math.max(0, Number(sl.customShares![k]) || 0) / total) * 100);
          sl.customShares![k] = val;
          remain -= val;
          if (val > maxV) {
            maxV = val;
            maxK = k;
          }
        });
        sl.customShares[maxK] = Math.max(0, (sl.customShares[maxK] || 0) + remain);
      }
      refreshAllUI();
      showStudioToast("✓ 已将招式占比归一化为 100%", { tone: "ok" });
    }
  });

  // Live range slider feedback without waiting for pointer release
  grid.addEventListener("input", (ev) => {
    const target = ev.target as HTMLInputElement | null;
    if (!target || target.dataset.slotRolls === undefined) return;
    const idx = Number(target.dataset.slotRolls);
    const sl = appStore.state.slots[idx];
    if (!sl) return;
    const r = clampNum(target.value, 0, 45, 28, true);
    sl.rolls = r.value;
    const strongEl = target.closest("label")?.querySelector("strong");
    if (strongEl) strongEl.textContent = String(r.value);
    scheduleRefreshUI();
  });

  grid.addEventListener("change", (ev) => {
    const el = ev.target as HTMLInputElement | HTMLSelectElement | null;
    if (!el) return;
    const sim = appStore.lastSimResult;

    if (el.dataset.slotWep4star !== undefined) {
      appStore.state.optWeaponFourStarOnly = (el as HTMLInputElement).checked;
      scheduleSaveWorkspace(150);
      syncGlobalOptControls();
      return;
    }

    if (el.dataset.slotInlineMain !== undefined) {
      const [idxStr, dk] = el.dataset.slotInlineMain.split(":");
      const idx = Number(idxStr);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      const val = el.value;
      const sr = sim?.slotResults?.find((r: any) => r.slotIdx === idx);
      pushUndoSnapshot(`切换 ${idx + 1}号位 [${dk === "d4" ? 4 : dk === "d5" ? 5 : 6}]号盘 → ${DISC_MAIN_ZH[val] || val}`);
      if (sl.buildMode === "pieces") {
        const pieceIdx = dk === "d4" ? 3 : dk === "d5" ? 4 : 5;
        if (sl.pieces?.[pieceIdx]) {
          sl.pieces[pieceIdx].main = val;
        }
      } else {
        if (sl.discAuto !== false && sr?.st) {
          sl.d4 = sr.st.d4 || sl.d4 || "CR";
          sl.d5 = sr.st.d5 || sl.d5 || "ELEM";
          sl.d6 = sr.st.d6 || sl.d6 || "ATK%";
        }
        sl.discAuto = false;
        (sl as any)[dk] = val;
      }
      refreshAllUI();
      return;
    }

    if (el.dataset.slotM !== undefined) {
      const sl = appStore.state.slots[Number(el.dataset.slotM)];
      if (!sl) return;
      sl.m = Number(el.value);
      refreshAllUI();
      return;
    }
    if (el.dataset.slotWep !== undefined) {
      const idx = Number(el.dataset.slotWep);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      const wid = el.value;
      sl.wid = wid;
      sl.ref = SC_WEPS[wid]?.r === "S" ? 1 : 5;
      refreshAllUI();
      return;
    }
    if (el.dataset.slotRef !== undefined) {
      const sl = appStore.state.slots[Number(el.dataset.slotRef)];
      if (!sl) return;
      sl.ref = Number(el.value);
      refreshAllUI();
      return;
    }
    if (el.dataset.slotFourpc !== undefined) {
      const sl = appStore.state.slots[Number(el.dataset.slotFourpc)];
      if (!sl) return;
      sl.fourPc = el.value;
      refreshAllUI();
      return;
    }
    if (el.dataset.slotTwopc !== undefined) {
      const sl = appStore.state.slots[Number(el.dataset.slotTwopc)];
      if (!sl) return;
      sl.twoPc = el.value;
      refreshAllUI();
      return;
    }
    if (el.dataset.slotDiscauto !== undefined) {
      const idx = Number(el.dataset.slotDiscauto);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      const sr = sim?.slotResults?.find((r: any) => r.slotIdx === idx);
      const checked = (el as HTMLInputElement).checked;
      sl.discAuto = checked;
      if (!checked && sr?.st) {
        sl.d4 = sr.st.d4;
        sl.d5 = sr.st.d5;
        sl.d6 = sr.st.d6;
      }
      refreshAllUI();
      return;
    }
    if (el.dataset.slotD4 !== undefined || el.dataset.slotD5 !== undefined || el.dataset.slotD6 !== undefined) {
      const dk = el.dataset.slotD4 !== undefined ? "d4" : el.dataset.slotD5 !== undefined ? "d5" : "d6";
      const idx = Number(dk === "d4" ? el.dataset.slotD4 : dk === "d5" ? el.dataset.slotD5 : el.dataset.slotD6);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      (sl as any)[dk] = el.value;
      refreshAllUI();
      return;
    }
    if (el.dataset.slotRolls !== undefined) {
      const sl = appStore.state.slots[Number(el.dataset.slotRolls)];
      if (!sl) return;
      const r = clampNum(el.value, 0, 45, 28, true);
      sl.rolls = r.value;
      refreshAllUI();
      return;
    }
    if (el.dataset.slotSubk !== undefined) {
      const [idxStr, sk] = el.dataset.slotSubk.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl) return;
      const r = clampNum(el.value, 0, 36, 0, true);
      sl.sub = { ...(sl.sub || {}), [sk]: r.value };
      if (r.clamped) {
        el.value = String(r.value);
        showStudioToast("单属性词条数有效范围为 0 ~ 36，已自动修正", { tone: "warn", durationMs: 2200 });
      }
      refreshAllUI();
      return;
    }
    if (el.dataset.pieceSet !== undefined) {
      const sl = appStore.state.slots[Number(el.dataset.pieceSet)];
      const p = sl?.pieces?.[sl.activePieceIdx || 0];
      if (!p) return;
      p.set = el.value;
      refreshAllUI();
      return;
    }
    if (el.dataset.pieceMain !== undefined) {
      const sl = appStore.state.slots[Number(el.dataset.pieceMain)];
      const p = sl?.pieces?.[sl.activePieceIdx || 0];
      if (!p) return;
      p.main = el.value;
      refreshAllUI();
      return;
    }
    if (el.dataset.pieceSub !== undefined) {
      const [idxStr, sk] = el.dataset.pieceSub.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      const p = sl?.pieces?.[sl.activePieceIdx || 0];
      if (!p) return;
      const r = clampNum(el.value, 0, 6, 0, true);
      if (!p.subs) p.subs = {};
      p.subs[sk] = r.value;
      if (r.clamped) {
        el.value = String(r.value);
        showStudioToast("单盘单项副词条强化次数为 0 ~ 6，已自动修正", { tone: "warn", durationMs: 2200 });
      }
      refreshAllUI();
      return;
    }
    if (el.dataset.panelF !== undefined) {
      const [idxStr, fk] = el.dataset.panelF.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl || !sl.panel) return;
      const ch = CHAR_MAP[sl.cid];
      const [min, rawMax, fb] = PANEL_BOUNDS[fk] || [0, 99999, 0];
      const max = fk === "cr" && ch?.wt !== "Armorer" ? 100 : rawMax;
      const r = clampNum(el.value, min, max, fb);
      (sl.panel as any)[fk] = r.value;
      if (r.clamped) {
        el.value = String(r.value);
        showStudioToast(`局外面板数值超出合理区间 (${min} ~ ${max})，已自动修正为 ${r.value}`, { tone: "warn", durationMs: 2400 });
      }
      refreshAllUI();
      return;
    }
    if (el.dataset.slotAdv !== undefined) {
      const [idxStr, fk] = el.dataset.slotAdv.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl) return;
      const [min, max, fb, isInt] = ADV_BOUNDS[fk] || [0, 1000, 0, false];
      const r = clampNum(el.value, min, max, fb, isInt);
      (sl as any)[fk] = r.value;
      if (r.clamped || r.invalid) {
        el.value = String(r.value);
        showStudioToast(`输入无效或超界，已修正至允许范围 (${min} ~ ${max})`, { tone: "warn", durationMs: 2400 });
      }
      refreshAllUI();
      return;
    }
    if (el.dataset.slotPct !== undefined) {
      const [idxStr, fk] = el.dataset.slotPct.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl) return;
      const minPct = fk === "uptime" ? 20 : 0;
      const r = clampNum(el.value, minPct, 100, 100);
      (sl as any)[fk] = r.value / 100.0;
      if (r.clamped || r.invalid) {
        el.value = String(r.value);
        showStudioToast(`覆盖率有效范围为 ${minPct}% ~ 100%，已自动修正`, { tone: "warn", durationMs: 2200 });
      }
      refreshAllUI();
      return;
    }
    if (el.dataset.slotStr !== undefined) {
      const [idxStr, fk] = el.dataset.slotStr.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl) return;
      (sl as any)[fk] = el.value;
      refreshAllUI();
      return;
    }
    if (el.dataset.slotBool !== undefined) {
      const [idxStr, fk] = el.dataset.slotBool.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl) return;
      (sl as any)[fk] = el.value === "1";
      refreshAllUI();
      return;
    }
    if (el.dataset.slotWeight !== undefined) {
      const sl = appStore.state.slots[Number(el.dataset.slotWeight)];
      if (!sl) return;
      const r = clampNum(el.value, 0, 2.5, 1.0);
      sl.weightMode = "manual";
      sl.weight = r.value;
      if (r.clamped || r.invalid) {
        el.value = String(r.value);
        showStudioToast("轮换动作权重有效范围为 0 ~ 2.5，已自动修正", { tone: "warn", durationMs: 2200 });
      }
      refreshAllUI();
      return;
    }
    if (el.dataset.slotCshOn !== undefined) {
      const idx = Number(el.dataset.slotCshOn);
      const sl = appStore.state.slots[idx];
      if (!sl) return;
      const checked = (el as HTMLInputElement).checked;
      sl.customSharesEnabled = checked;
      if (checked && !sl.customShares) {
        const sh = CHAR_MAP[sl.cid]?.prof?.shares || { basic: 0.3, dash: 0.1, ex: 0.25, chain: 0.12, ult: 0.23, aftershock: 0 };
        sl.customShares = {
          basic: Math.round((sh.basic || 0) * 100),
          dash: Math.round((sh.dash || 0) * 100),
          ex: Math.round((sh.ex || 0) * 100),
          chain: Math.round((sh.chain || 0) * 100),
          ult: Math.round((sh.ult || 0) * 100),
          aftershock: Math.round((sh.aftershock || 0) * 100)
        };
      }
      refreshAllUI();
      return;
    }
    if (el.dataset.slotCsh !== undefined) {
      const [idxStr, k] = el.dataset.slotCsh.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl || !sl.customShares) return;
      const r = clampNum(el.value, 0, 100, 0);
      (sl.customShares as any)[k] = r.value;
      if (r.clamped || r.invalid) el.value = String(r.value);
      refreshAllUI();
      return;
    }
    if (el.dataset.slotExtra !== undefined) {
      const [idxStr, k] = el.dataset.slotExtra.split(":");
      const sl = appStore.state.slots[Number(idxStr)];
      if (!sl) return;
      if (!sl.slotExtra) {
        sl.slotExtra = { atk_pct: 0, atk_flat: 0, cr: 0, cd: 0, dmg: 0, def_shred: 0, pen: 0, res_shred: 0, ap: 0, final_mult: 0 };
      }
      const [min, max] = EXTRA_BOUNDS[k] || [-500, 5000];
      const r = clampNum(el.value, min, max, 0);
      (sl.slotExtra as any)[k] = r.value;
      if (r.clamped || r.invalid) {
        el.value = String(r.value);
        showStudioToast(`额外补正超出范围 (${min} ~ ${max})，已自动修正`, { tone: "warn", durationMs: 2200 });
      }
      refreshAllUI();
    }
  });

  // Persist tuning & expert drawer open state in capture phase (HTML <details> toggle does not bubble)
  grid.addEventListener(
    "toggle",
    (ev) => {
      const det = ev.target as HTMLDetailsElement | null;
      if (!det || det.tagName !== "DETAILS") return;
      if (det.dataset.slotTune !== undefined) {
        const idx = Number(det.dataset.slotTune);
        const cur = Array.isArray(appStore.state.slotTuneOpen) ? [...appStore.state.slotTuneOpen] : [false, false, false];
        const wasOpen = Boolean(cur[idx]);
        cur[idx] = det.open;
        appStore.state.slotTuneOpen = [Boolean(cur[0]), Boolean(cur[1]), Boolean(cur[2])];
        scheduleSaveWorkspace(150);
        // Compute lazy +1 substat gains ONLY for this card when user first opens its tuning drawer (0ms sim!)
        if (det.open && !wasOpen) {
          refreshSingleSlotCardOnly(idx);
        }
      } else if (det.dataset.slotAdvDrawer !== undefined) {
        const idx = Number(det.dataset.slotAdvDrawer);
        const cur = Array.isArray(appStore.state.slotAdvOpen) ? [...appStore.state.slotAdvOpen] : [false, false, false];
        cur[idx] = det.open;
        appStore.state.slotAdvOpen = [Boolean(cur[0]), Boolean(cur[1]), Boolean(cur[2])];
        scheduleSaveWorkspace(150);
      }
    },
    true
  );

  // Keyboard Arrow/Home/End support on build-mode tablists inside cards
  grid.addEventListener("keydown", (ev: KeyboardEvent) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight" && ev.key !== "Home" && ev.key !== "End") return;
    const tab = (ev.target as HTMLElement | null)?.closest<HTMLElement>('.bm-tabs [role="tab"]');
    if (!tab) return;
    const tablist = tab.closest<HTMLElement>(".bm-tabs");
    if (!tablist) return;
    const tabs = Array.from(tablist.querySelectorAll<HTMLElement>('[role="tab"]'));
    const curIdx = tabs.indexOf(tab);
    if (curIdx < 0 || tabs.length < 2) return;
    ev.preventDefault();
    const nextIdx =
      ev.key === "ArrowRight"
        ? (curIdx + 1) % tabs.length
        : ev.key === "ArrowLeft"
        ? (curIdx - 1 + tabs.length) % tabs.length
        : ev.key === "Home"
        ? 0
        : tabs.length - 1;
    tabs[nextIdx].focus({ preventScroll: true });
    tabs[nextIdx].click();
  });
}

// ============================================================================
// Section 04: 8-Dimension Swap-Cancel Engine & Interactive SVG Timeline Sequencer
// ============================================================================
function estimateSvgTextPx(str: string, fontSize = 11): number {
  let px = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0x2e80) {
      px += fontSize * 1.04;
    } else if (code >= 65 && code <= 90) {
      px += fontSize * 0.66;
    } else {
      px += fontSize * 0.57;
    }
  }
  return px;
}

function fitSvgLabel(str: string, availPx: number, fontSize = 11): string {
  const pad = 10;
  const maxInner = availPx - pad;
  if (maxInner < 18 || !str) return "";
  if (estimateSvgTextPx(str, fontSize) <= maxInner) return str;

  const ellipsisPx = fontSize * 0.85;
  const budget = maxInner - ellipsisPx;
  if (budget < 10) return "";

  let acc = 0;
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const w = ch.charCodeAt(0) >= 0x2e80 ? fontSize * 1.04 : fontSize * 0.6;
    if (acc + w > budget) break;
    acc += w;
    out += ch;
  }
  return out ? `${out}…` : "";
}

function renderSection04SwapAndTimeline(sim: any) {
  const wrap = document.getElementById("sec04Body");
  if (!wrap) return;
  const curView = appStore.state.studioView || "build";
  if (curView !== "timeline" && curView !== "all") return;
  const prevSvgScrollLeft = wrap.querySelector<HTMLElement>("#timelineSvgWrap")?.scrollLeft || 0;

  const sc = appStore.state.env.swapConfig || makeDefaultSwapConfig("standard");
  const qa = sim.qaSwap || evalSwapCancelEngine([], sc, appStore.state.env);
  const active = getActiveMembersForUI();
  const tl = sim.timelineAnalysis || appStore.state.env.timelineAnalysis || analyzeTimeline(appStore.state.timelineBlocks, active);

  const swapBaseSig = computeSwapBaseSignature();
  const buildPresetGridHtml = (list: any[]) =>
    list
      .map(
        ({ p, dps, dpr, sec, exposed, pending }) => `
      <div class="swap-pcard ${!appStore.state.env.timelineCoupled && sc.preset === p.id ? "active" : ""}" role="button" tabindex="0" data-swap-preset="${p.id}" aria-pressed="${!appStore.state.env.timelineCoupled && sc.preset === p.id}">
        <div class="row" style="justify-content:space-between;">
          <strong>${escHtml(p.name)}</strong>
          <span class="badge ${p.id === "sweaty" ? "b-warn" : "b-info"}">${escHtml(p.tag)}</span>
        </div>
        ${
          pending
            ? `<div class="mono muted" style="font-size:12px;margin:5px 0;">后台推演中…</div>
               <div class="muted" style="font-size:12px;">单轮DPR —</div>`
            : `<div class="mono" style="font-size:13px;font-weight:800;margin:5px 0;color:var(--primary);">真实DPS: ${fmtNum(dps)} · 轴长 ${sec.toFixed(1)}s</div>
               <div class="muted" style="font-size:12px;">单轮DPR ${fmtWan(dpr)}${exposed > 0.5 ? ` · 裸露 ${exposed.toFixed(1)}s` : " · 无敌帧保护"}</div>`
        }
        <div class="muted" style="font-size:12px;margin-top:4px;line-height:1.45;">${escHtml(p.desc)}</div>
      </div>
    `
      )
      .join("");

  let presetComparisons = swapPresetMemoVal;
  if (swapPresetMemoKey !== swapBaseSig || !presetComparisons.length) {
    // Paint immediately with active preset's live values + lightweight placeholder for the other 4 presets, then compute off-thread
    presetComparisons = (Object.values(SWAP_PRESETS) as any[]).map((p: any) => {
      if (!appStore.state.env.timelineCoupled && sc.preset === p.id) {
        return {
          p,
          dps: sim.teamActualDps,
          dpr: sim.teamDpr,
          sec: sim.cycleSec,
          exposed: sim.qaSwap?.exposedSec || 0,
          pending: false
        };
      }
      return { p, dps: 0, dpr: 0, sec: 0, exposed: 0, pending: true };
    });

    if (swapPresetLoadingKey !== swapBaseSig) {
      swapPresetLoadingKey = swapBaseSig;
      const mySeq = ++swapPresetReqSeq;
      const slotsSnap = deepClone(appStore.state.slots);
      const envSnap = deepClone(appStore.state.env);
      delete envSnap.timelineAnalysis;
      delete envSnap.timelineBlocks;
      const applySwapRes = (resList: any[]) => {
        if (mySeq !== swapPresetReqSeq) return;
        swapPresetMemoKey = swapBaseSig;
        swapPresetMemoVal = resList;
        swapPresetLoadingKey = "";
        const host = document.getElementById("sec04Body")?.querySelector<HTMLElement>(".swap-preset-grid");
        if (host && computeSwapBaseSignature() === swapBaseSig) {
          morphContainerHtml(host, buildPresetGridHtml(resList), { lang: appStore.state.lang || "zh" });
        }
      };
      runSwapPresetComparisonsInWorker(slotsSnap, envSnap)
        .then(({ result }) => applySwapRes(result))
        .catch((err: any) => {
          if (mySeq !== swapPresetReqSeq || err instanceof WorkerCancelledError) return;
          const syncList = (Object.values(SWAP_PRESETS) as any[]).map((p: any) => {
            const testEnv = { ...envSnap, swapConfig: makeDefaultSwapConfig(p.id), timelineCoupled: false };
            const r = simulateTeamV2(slotsSnap, testEnv, CHAR_MAP, SC_WEPS, { fastMode: false, skipSoloBaseline: true });
            return { p, dps: r.teamActualDps, dpr: r.teamDpr, sec: r.cycleSec, exposed: r.qaSwap?.exposedSec || 0 };
          });
          applySwapRes(syncList);
        });
    }
  }

  const selectedBlk =
    appStore.state.timelineBlocks.find((b) => b.id === appStore.state.selectedBlockId) ||
    appStore.state.timelineBlocks[0] ||
    null;

  const buildCeilingCardHtml = (ceil: CeilingAndSensitivityResult) => {
    const tc = ceil.theoreticalCeiling;
    const sens = ceil.executionSensitivity;
    const isShiyu = ceil.mode === "shiyu";
    const srcTag = tc.frameSource === "blk_exact" ? ".blk 实测帧表" : "60 FPS 校准帧表";
    const tierRows = [
      { label: "Layer 1 理论极限 (0f)", dps: tc.ceilingDps, score: isShiyu ? tc.ceilingShiyuScore : tc.ceilingDaScore, extra: `时停省 ${tc.timerFreezeSavedSec.toFixed(1)}s · 拦截CD冲突 ${tc.switchCdViolationsPrevented} 次`, cls: "b-ok" },
      { label: sens.p90.label, dps: sens.p90.dps, score: isShiyu ? sens.p90.shiyuScore : sens.p90.daScore, extra: `${sens.p90.deltaPct}% (${sens.p90.delayMs}ms延迟)`, cls: "b-info" },
      { label: sens.p50.label, dps: sens.p50.dps, score: isShiyu ? sens.p50.shiyuScore : sens.p50.daScore, extra: `${sens.p50.deltaPct}% (${sens.p50.delayMs}ms延迟)`, cls: "b-info" },
      { label: sens.p20.label, dps: sens.p20.dps, score: isShiyu ? sens.p20.shiyuScore : sens.p20.daScore, extra: `${sens.p20.deltaPct}%${sens.p20.missedParry ? " · 漏黄光" : ""}`, cls: "b-warn" }
    ];
    return `
      <div class="card" style="margin:10px 0;padding:10px 12px;border:1px solid var(--border);background:color-mix(in srgb,var(--surface-2,var(--card)) 88%,transparent);">
        <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div class="row" style="gap:6px;flex-wrap:wrap;">
            <strong>理论极限上限 vs 实战断轴容错</strong>
            <span class="badge b-info mono">${srcTag}</span>
            <span class="badge mono">${ceil.logicFps} FPS · ${ceil.stageDurationFrames}f</span>
          </div>
          <span class="muted mono" style="font-size:11px;">有效动作 ${tc.effectiveActionsCount} · 失衡窗 ${tc.stunWindowsCount} · 紊乱/异放 ${tc.anomalyProcsCount}</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:6px;">
          ${tierRows
            .map(
              (tr) => `
            <div style="padding:6px 8px;border-radius:8px;border:1px solid var(--border);background:var(--card);">
              <div class="row" style="justify-content:space-between;gap:4px;">
                <span style="font-size:11px;font-weight:700;">${escHtml(tr.label)}</span>
                <span class="badge ${tr.cls} mono" style="font-size:10px;">${fmtNum(tr.score)}分</span>
              </div>
              <div class="mono" style="font-size:12px;font-weight:800;margin-top:2px;">DPS ${fmtNum(tr.dps)}/s</div>
              <div class="muted mono" style="font-size:10.5px;">${escHtml(tr.extra)}</div>
            </div>`
            )
            .join("")}
        </div>
        ${
          sens.cliffWarnings.length > 0
            ? `<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px;">
                ${sens.cliffWarnings
                  .map(
                    (w) => `<span class="badge ${w.severity === "high" ? "b-warn" : w.severity === "warn" ? "b-warn" : "b-info"}" title="${escHtml(w.detail)}">⚠ ${escHtml(w.title)}</span>`
                  )
                  .join("")}
              </div>`
            : `<div class="muted" style="font-size:11px;margin-top:6px;">✓ 当前轴线在 P90~P50 延迟范围内未检测到掉星或跨时间档位断轴悬崖。</div>`
        }
      </div>`;
  };

  const ceilingCachedNow = active.length > 0 && ceilingMemoKey === currentSimSignature && ceilingMemoVal;
  const ceilingInitialHtml = !active.length
    ? ""
    : ceilingCachedNow
    ? `<div id="tlCeilingHost">${buildCeilingCardHtml(ceilingMemoVal!)}</div>`
    : `<div id="tlCeilingHost"><div class="card" style="margin:10px 0;padding:10px 12px;border:1px solid var(--border);"><span class="muted mono" style="font-size:11.5px;">60 FPS 理论极限上限与 P90~P50 实战断轴容错推演中…</span></div></div>`;

  wrap.innerHTML = `
    <div class="swap-preset-grid">
      ${buildPresetGridHtml(presetComparisons)}
    </div>

    ${ceilingInitialHtml}

    <details class="physics-drawer" id="physicsDrawerEl" ${physicsDrawerOpen ? "open" : ""}>
      <summary>
        <span>八维合轴底层物理参数精调矩阵</span>
        <span class="mono muted" style="font-size:12px;font-weight:600;">
          破韧期 <strong style="color:var(--foreground);">${qa.outStunSec.toFixed(1)}s</strong> + 失衡期 <strong style="color:var(--foreground);">${qa.inStunSec.toFixed(1)}s</strong> · 并行省帧 <strong class="txt-ok">-${qa.savedOverlapSec.toFixed(1)}s</strong> = 实轴 <strong style="color:var(--primary);">${qa.cycleSec.toFixed(1)}s</strong>
        </span>
      </summary>
      <div class="physics-drawer-body">
        <div class="ws-grid-4">
          <label class="ws-field">
            <span>1. 脱手帧并行复用率: <strong class="mono">${Math.round(sc.commitOverlap * 100)}%</strong></span>
            <input type="range" min="0" max="100" step="2" value="${Math.round(sc.commitOverlap * 100)}" id="sc_overlap">
          </label>

          <label class="ws-field">
            <span>2. 合轴安全与闪避垫步策略</span>
            <select id="sc_safety">
              <option value="safe_only" ${sc.safetyPolicy === "safe_only" ? "selected" : ""}>仅无敌帧/快支保护帧安全合轴 (零战损)</option>
              <option value="dodge_cancel" ${sc.safetyPolicy === "dodge_cancel" ? "selected" : ""}>裸露招式垫步闪避取消离场 (0.18s损耗)</option>
              <option value="aggressive" ${sc.safetyPolicy === "aggressive" ? "selected" : ""}>激进零帧硬切同屏双打 (裸露 ${qa.exposedSec.toFixed(1)}s)</option>
            </select>
          </label>

          <label class="ws-field">
            <span>3. 持续引导技防断招保护</span>
            <select id="sc_prot_chan">
              <option value="1" ${sc.protectChanneled !== false ? "selected" : ""}>等待终结击出手再切 (派派/可琳/安东不丢伤)</option>
              <option value="0" ${sc.protectChanneled === false ? "selected" : ""}>强行提前硬切压轴 (引导角色截断丢尾段倍率)</option>
            </select>
          </label>

          <label class="ws-field">
            <span>4. 短轴拐爆发窗穿插续杯率: <strong class="mono">${Math.round((sc.buffWeave ?? 0.9) * 100)}%</strong></span>
            <input type="range" min="40" max="100" step="2" value="${Math.round((sc.buffWeave ?? 0.9) * 100)}" id="sc_weave">
            <small class="muted">妮可3.5s覆盖 ${(qa.nicoleCov * 100).toFixed(0)}% · 丽娜0影 ${(qa.rinaCovM0 * 100).toFixed(0)}%</small>
          </label>

          <label class="ws-field">
            <span>5. 失衡连携取消手法 (主C约 ${qa.chainCountCarry.toFixed(1)} 连)</span>
            <select id="sc_chain">
              <option value="auto" ${sc.chainTech === "auto" ? "selected" : ""}>按阵容智能择优</option>
              <option value="single_skip" ${sc.chainTech === "single_skip" ? "selected" : ""}>1连携极速取消 (省时打直伤)</option>
              <option value="triple_std" ${sc.chainTech === "triple_std" ? "selected" : ""}>常规顺序打满3连携 (新手默认)</option>
              <option value="double_carry" ${sc.chainTech === "double_carry" ? "selected" : ""}>手动取消重击 · 主C双连携 (主流进阶)</option>
              <option value="triple_carry" ${sc.chainTech === "triple_carry" ? "selected" : ""}>耀嘉音/琉音/诺姆 · 强转主C三~四连携</option>
            </select>
          </label>

          <label class="ws-field">
            <span>6. 黄光闪A振刀(双反)次数/轮: <strong class="mono">${sc.parryCount}</strong> 次</span>
            <input type="range" min="0" max="6" step="0.5" value="${sc.parryCount}" id="sc_parry">
            <small class="${qa.assistNet < -0.5 ? "txt-warn" : "muted"}">支援点: 回复+${qa.assistEarned.toFixed(1)} / 消耗-${qa.assistSpent.toFixed(1)} (${qa.assistNet >= 0 ? "循环充沛" : "透支警告"})</small>
          </label>

          <label class="ws-field">
            <span>7. 预输入/闪A取消后摇密度: <strong class="mono">${Math.round((sc.cancelDensity ?? 0.6) * 100)}%</strong></span>
            <input type="range" min="0" max="100" step="5" value="${Math.round((sc.cancelDensity ?? 0.6) * 100)}" id="sc_cancel">
            <small class="muted">快支 ${qa.totalQA.toFixed(1)}次/轮 · 静听嘉音 ${qa.astralStacks.toFixed(1)}层(+${(qa.astralDmg * 100).toFixed(1)}%)</small>
          </label>

          <label class="ws-field">
            <span>8. 双异常99%压条与喧响对轴</span>
            <div class="row" style="gap:6px;">
              <select id="sc_prestack" style="flex:1;">
                <option value="none" ${sc.anomPrestack === "none" ? "selected" : ""}>随缘挂异常</option>
                <option value="standard" ${sc.anomPrestack === "standard" ? "selected" : ""}>常规交替紊乱</option>
                <option value="prestack_99" ${sc.anomPrestack === "prestack_99" ? "selected" : ""}>99%压条瞬爆紊乱(+2s结算)</option>
              </select>
              <select id="sc_decibel" style="flex:1;">
                <option value="sequential" ${sc.decibelSync === "sequential" ? "selected" : ""}>大招随缘开</option>
                <option value="aligned" ${sc.decibelSync === "aligned" ? "selected" : ""}>对轴失衡大招</option>
                <option value="double_ult" ${sc.decibelSync === "double_ult" ? "selected" : ""}>喧响极限双大</option>
              </select>
            </div>
          </label>
        </div>

        ${
          active.length > 0
            ? `
          <div class="ws-grid-3" style="margin-top:12px;">
            ${active
              .map((m) => {
                const sp = getCharSwapProfile(m.ch);
                return `
                  <div class="char-swap-tag">
                    <div class="row" style="justify-content:space-between;">
                      <strong>${escHtml(m.ch.n)} · ${escHtml(ARCHETYPE_LABELS[sp.archetype] || sp.archetype)}</strong>
                      <button class="btn btn-xs" data-ws-edit-char-swap="${escHtml(m.ch.id)}">改帧数</button>
                    </div>
                    <div class="mono muted" style="font-size:12px;margin-top:2px;">可脱手 ${sp.commitSec}s · ${escHtml(SAFETY_LABELS[sp.safety] || sp.safety)} · 快支 ${sp.qaOut}/轮</div>
                    <div class="muted" style="font-size:12px;margin-top:2px;">${escHtml(sp.note || "")}</div>
                  </div>
                `;
              })
              .join("")}
          </div>
        `
            : ""
        }
      </div>
    </details>

    <div class="gantt-panel" style="margin-top:12px;">
      <div class="gantt-toolbar">
        <div>
          <div style="font-weight:700;font-size:14px;">可视化多轨合轴排轴工作台 (Interactive Gantt Action Sequencer)</div>
          <div class="gantt-legend" style="margin-top:4px;">
            <span class="gantt-legend-item"><i class="gantt-swatch solid"></i><span>实心 = 前台操作帧</span></span>
            <span class="gantt-legend-item"><i class="gantt-swatch hatch"></i><span>斜纹 = 切人后后台脱手并行帧</span></span>
            <span class="gantt-legend-item"><i class="gantt-swatch danger"></i><span>红框 = 裸露合轴或早切截断</span></span>
            <span class="gantt-legend-item"><span class="muted">点击任一动作块可在下方精调帧数</span></span>
          </div>
        </div>
        <div class="row" style="gap:6px;">
          <label class="chk-pill">
            <input type="checkbox" id="tlAutoSnapChk" ${appStore.state.autoSnapTimeline ? "checked" : ""}> 调切人点自动顺延后续动作
          </label>
          <button type="button" class="btn ${appStore.state.env.timelineCoupled ? "btn-primary" : ""}" id="tlCoupleToggleBtn" aria-pressed="${appStore.state.env.timelineCoupled ? "true" : "false"}">
            ${appStore.state.env.timelineCoupled ? "[已开启] 实轴直接驱动主计算器" : "[点击开启] 用此实轴驱动主计算器"}
          </button>
          <button type="button" class="btn" id="tlRegenSmartBtn">按当前手法重排标准轴</button>
          <button type="button" class="btn" id="tlAddBlockBtn">+ 追加招式块</button>
        </div>
      </div>

      ${
        appStore.state.timelineStale
          ? `<div class="tl-dirty-banner is-stale">
              <span>⚠ 队伍或合轴参数已变更，已为你保留手动编辑的排轴，不会静默覆盖。</span>
              <div class="tl-dirty-actions">
                <button type="button" class="btn btn-xs btn-primary" id="tlRegenFromBannerBtn">按当前配置重新生成标准轴</button>
                <button type="button" class="btn btn-xs" id="tlDismissStaleBtn">保持手动（关闭提示）</button>
              </div>
            </div>`
          : appStore.state.timelineDirty
          ? `<div class="tl-dirty-banner">
              <span>✎ 已开启手动排轴保护：更换队伍或微调参数时不会静默覆盖你的排轴（如需重排请点击「按当前手法重排标准轴」）。</span>
              <div class="tl-dirty-actions">
                <button type="button" class="btn btn-xs" id="tlRegenFromBannerBtn">按当前配置重新生成标准轴</button>
              </div>
            </div>`
          : ""
      }

      <div class="tl-metrics mono">
        <span class="tl-stat-chip">总动作块 <strong>${tl.blockCount}</strong></span>
        <span class="tl-stat-chip">顺序总耗时 <strong>${tl.seqCycleSec.toFixed(2)}s</strong></span>
        <span class="tl-stat-chip">合轴压缩后实轴 <strong>${tl.cycleSec.toFixed(2)}s</strong></span>
        <span class="tl-stat-chip">并行省帧 <strong class="txt-ok">-${tl.savedSec.toFixed(2)}s (${(tl.overlapPct * 100).toFixed(1)}%)</strong></span>
        <span class="tl-stat-chip">首领失衡 <strong>${
          tl.autoStunTriggered
            ? `${tl.autoStunStartSec.toFixed(1)}s 打满${tl.totalizeTriggered ? " (决算瞬结)" : ""}`
            : `单轮破韧 ${((tl.dazeFillRatio || 0) * 100).toFixed(0)}%`
        }</strong></span>
        ${
          (tl.anomEvents?.length || 0) > 0
            ? `<span class="tl-stat-chip ${tl.disorderIcdHits > 0 ? "txt-warn" : ""}">异常 <strong>${tl.anomEvents.length}次</strong> · 紊乱 <strong>${tl.disorderCount || 0}次${
                (tl.polarityDisorderCount || 0) > 0 ? ` (含极性${tl.polarityDisorderCount}次)` : ""
              }${
                tl.disorderAvgMv ? ` (${Math.round(tl.disorderAvgMv * 100)}%)` : ""
              }${tl.disorderIcdHits > 0 ? ` · 3sCD撞车${tl.disorderIcdHits}次` : ""}</strong></span>`
            : ""
        }
        ${
          (tl.vortexCount || 0) > 0
            ? `<span class="tl-stat-chip">风化涡流 <strong class="tl-accent-vortex">${tl.vortexCount}次${
                tl.vortexAvgMv ? ` (${Math.round(tl.vortexAvgMv * 100)}%)` : ""
              }</strong></span>`
            : ""
        }
        ${
          (tl.refringeCount || 0) > 0 || (tl.luminizeCount || 0) > 0
            ? `<span class="tl-stat-chip">流明折光/耀化 <strong class="tl-accent-luminize">折光${tl.refringeCount || 0}次 · 耀化${tl.luminizeCount || 0}次</strong></span>`
            : ""
        }
        ${
          (tl.settlementEvents?.length || 0) > 0
            ? `<span class="tl-stat-chip">机制结算 <strong class="txt-info">${escHtml(
                tl.settlementEvents
                  .slice(0, 4)
                  .map((e: any) => `${e.label}@${Number(e.t).toFixed(1)}s`)
                  .join(" · ") +
                  (tl.settlementEvents.length > 4 ? ` 等${tl.settlementEvents.length}次` : "")
              )}</strong></span>`
            : ""
        }
        <span class="tl-stat-chip">安全合轴 <strong>${tl.safeSwaps}次</strong></span>
        <span class="tl-stat-chip ${tl.exposedSwaps > 0 ? "txt-warn" : ""}">裸露合轴 <strong>${tl.exposedSwaps}次 (${tl.exposedSec.toFixed(1)}s)</strong></span>
        ${tl.nicoleCov !== null && tl.nicoleCov !== undefined ? `<span class="tl-stat-chip">妮可减防覆盖1号位 <strong>${(tl.nicoleCov * 100).toFixed(1)}%</strong></span>` : ""}
        ${tl.rinaCov !== null && tl.rinaCov !== undefined ? `<span class="tl-stat-chip">丽娜穿透覆盖1号位 <strong>${(tl.rinaCov * 100).toFixed(1)}%</strong></span>` : ""}
        ${tl.hormoneCov !== null && tl.hormoneCov !== undefined ? `<span class="tl-stat-chip ${tl.hormoneCov < 0.62 ? "txt-warn" : ""}">激素朋克覆盖1号位 <strong>${(tl.hormoneCov * 100).toFixed(1)}%</strong></span>` : ""}
      </div>

      ${
        Array.isArray(tl.agentTelemetry) && tl.agentTelemetry.length > 0
          ? `
        <div class="tl-agent-tele-grid mono">
          ${tl.agentTelemetry
            .map((at: any) => {
              const hasEDef = at.energyDeficits > 0;
              const hasDDef = at.decibelDeficits > 0;
              const covTags: string[] = [];
              if (at.nicoleCov !== null && at.nicoleCov !== undefined && at.slotIdx === 0) {
                covTags.push(`妮可 ${(at.nicoleCov * 100).toFixed(0)}%`);
              }
              if (at.rinaCov !== null && at.rinaCov !== undefined && at.slotIdx === 0) {
                covTags.push(`丽娜 ${(at.rinaCov * 100).toFixed(0)}%`);
              }
              if (at.hormoneCov !== null && at.hormoneCov !== undefined) {
                covTags.push(`激素 ${(at.hormoneCov * 100).toFixed(0)}%`);
              }
              if (at.frostbiteCov > 0.05 && at.slotIdx === 0) {
                covTags.push(`霜寒 ${(at.frostbiteCov * 100).toFixed(0)}%`);
              }
              return `
                <div class="tl-agent-tele-card">
                  <div class="tl-agent-tele-head">
                    <strong>${at.slotIdx + 1}号 · ${escHtml(at.name)} (${escHtml(at.fourPc)}4)</strong>
                    <span class="muted">回能 ${at.erPerSec}/s · 动作量 ×${(at.mvVolume ?? 1).toFixed(2)}</span>
                  </div>
                  <div class="tl-agent-tele-row">
                    <span class="${hasEDef ? "txt-warn" : ""}">能量: <strong>${at.energyStart}→低${at.energyMin}→终${at.energyEnd}</strong>${
                hasEDef ? ` [断档${at.energyDeficits}次]` : ""
              }</span>
                    <span class="${hasDDef ? "txt-warn" : ""}">喧响: <strong>+${at.decibelEarned} (峰${at.decibelPeak}/${at.decibelCap})</strong>${
                at.freeUltsUsed > 0 ? ` [赠大×${at.freeUltsUsed}]` : ""
              }${hasDDef ? ` [缺口${at.decibelDeficits}次]` : ""}</span>
                  </div>
                  ${
                    covTags.length > 0
                      ? `<div class="tl-agent-tele-row"><span>实轴吃拐积分: <strong>${escHtml(covTags.join(" · "))}</strong></span></div>`
                      : ""
                  }
                </div>
              `;
            })
            .join("")}
        </div>
      `
          : ""
      }

      <div class="tl-svg-container" id="timelineSvgWrap">
        ${renderTimelineSVG(appStore.state.timelineBlocks, active, tl, selectedBlk?.id)}
      </div>

      <div id="tlInspectorHost">
        ${selectedBlk ? renderSelectedBlockInspector(selectedBlk, active, sim, tl) : ""}
      </div>
    </div>
  `;

  const svgWrap = wrap.querySelector<HTMLElement>("#timelineSvgWrap");
  if (svgWrap && prevSvgScrollLeft > 0) {
    svgWrap.scrollLeft = prevSvgScrollLeft;
  }

  bindSection04Events(wrap, active, sim, tl);
  if (active.length > 0 && !ceilingCachedNow) {
    const targetSig = currentSimSignature;
    void yieldAfterPaint().then(() => {
      if (currentSimSignature !== targetSig) return;
      const host = document.getElementById("tlCeilingHost");
      if (!host || !host.isConnected) return;
      const ceil = getMemoizedCeilingAnalysis(appStore.lastSimResult || sim);
      morphContainerHtml(host, buildCeilingCardHtml(ceil), { lang: appStore.state.lang || "zh" });
    });
  }
}

function renderTimelineSVG(blocks: any[], activeMembers: any[], tl: any, selectedId?: string) {
  if (!blocks || blocks.length === 0 || activeMembers.length === 0) {
    return `<div class="muted" style="padding:22px;text-align:center;">暂无排轴动作块，请先上阵角色或点击「按当前手法重排标准轴」。</div>`;
  }

  const lang = appStore.state.lang || "zh";
  const tr = (s: string) => translateText(s, lang);

  const maxT = Math.max(12, Math.ceil((tl.cycleSec || 18) + 1.0));
  const leftPad = 152;
  const rightPad = 24;
  const targetWidth = 1320;
  const pxPerSec = Math.max(58, (targetWidth - leftPad - rightPad) / maxT);
  const width = Math.round(leftPad + maxT * pxPerSec + rightPad);

  const phaseY = 6;
  const phaseH = 20;
  const rulerY = 28;
  const topPad = 50;
  const trackH = 46;
  const bossTrackY = topPad + activeMembers.length * trackH + 2;
  const bossTrackH = 36;

  // Greedily pack buff windows into non-overlapping lanes
  const buffLanes: number[] = [];
  const placedBuffs = (tl.buffWindows || []).map((bw: any, idx: number) => {
    let lane = 0;
    while (lane < buffLanes.length && buffLanes[lane] > bw.start + 0.02) {
      lane++;
    }
    buffLanes[lane] = bw.end;
    return { ...bw, lane, idx };
  });

  const buffSectionPad = placedBuffs.length > 0 ? 8 : 0;
  const buffLaneH = 20;
  const buffTotalH = placedBuffs.length > 0 ? buffSectionPad + Math.max(1, buffLanes.length) * buffLaneH + 6 : 0;
  const height = bossTrackY + bossTrackH + buffTotalH + 10;

  const xOf = (sec: number) => leftPad + sec * pxPerSec;

  const stunStart = Math.max(0, Math.min(maxT, tl.stunStartSec ?? maxT * 0.5));
  const stunEnd = Math.max(stunStart, Math.min(maxT, tl.stunEndSec ?? maxT));
  const stunX = xOf(stunStart);
  const stunW = Math.max(0, xOf(stunEnd) - stunX);
  const preStunW = Math.max(0, stunX - leftPad);

  // ZZZ in-game track palette (Electric blue, Ether pink, Fire orange) on an ink-black lane
  const trackColors = ["#1f7ae0", "#e0306d", "#e06a00"];

  let defsSvg = `
    <pattern id="tlHatch0" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="8" height="8" fill="#1f7ae0" fill-opacity="0.18" />
      <line x1="0" y1="0" x2="0" y2="8" stroke="#6bb4ff" stroke-opacity="0.55" stroke-width="2" />
    </pattern>
    <pattern id="tlHatch1" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="8" height="8" fill="#e0306d" fill-opacity="0.18" />
      <line x1="0" y1="0" x2="0" y2="8" stroke="#ff7aa6" stroke-opacity="0.55" stroke-width="2" />
    </pattern>
    <pattern id="tlHatch2" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="8" height="8" fill="#e06a00" fill-opacity="0.18" />
      <line x1="0" y1="0" x2="0" y2="8" stroke="#ffa64d" stroke-opacity="0.55" stroke-width="2" />
    </pattern>
    <pattern id="tlHatchDanger" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="8" height="8" fill="#ff3e3e" fill-opacity="0.2" />
      <line x1="0" y1="0" x2="0" y2="8" stroke="#ff7b7b" stroke-opacity="0.7" stroke-width="2.2" />
    </pattern>
  `;

  // Phase header ribbon (strictly above ruler & tracks — never collides with bars)
  const phaseLabelTitle = lang === "en" ? "PHASE" : lang === "ja" ? "フェーズ" : "战斗阶段";
  const outStunTitle = tr("失衡外破韧期");
  const inStunTitle = tr(tl.autoStunTriggered ? "实轴失衡爆发期" : "预期爆发阶段");

  const phaseSvg = `
    <text x="12" y="${phaseY + 14}" fill="var(--muted-foreground)" font-size="11" font-weight="700">${escHtml(phaseLabelTitle)}</text>
    ${
      preStunW > 24
        ? `
      <rect x="${leftPad}" y="${phaseY}" width="${Math.max(0, preStunW - 2)}" height="${phaseH}" rx="4" fill="var(--secondary)" opacity="0.85" />
      <text x="${leftPad + 8}" y="${phaseY + 14}" fill="var(--muted-foreground)" font-size="11" font-weight="600">${escHtml(fitSvgLabel(`${outStunTitle} (0.0s – ${stunStart.toFixed(1)}s)`, preStunW - 6, 11))}</text>
    `
        : ""
    }
    ${
      stunW > 24
        ? `
      <rect x="${stunX}" y="${phaseY}" width="${stunW}" height="${phaseH}" rx="4" fill="#ffe01b" fill-opacity="0.14" stroke="#ffe01b" stroke-opacity="0.5" stroke-width="1" />
      <text x="${stunX + 8}" y="${phaseY + 14}" fill="var(--primary)" font-size="11" font-weight="700">${escHtml(fitSvgLabel(`${inStunTitle} (${stunStart.toFixed(1)}s – ${stunEnd.toFixed(1)}s)`, stunW - 6, 11))}</text>
    `
        : ""
    }
    ${
      stunW > 0
        ? `<rect x="${stunX}" y="${topPad - 2}" width="${stunW}" height="${activeMembers.length * trackH + bossTrackH}" fill="#ffe01b" fill-opacity="0.05" pointer-events="none" />`
        : ""
    }
  `;

  // Time Ruler & vertical gridlines
  const timeHeader = lang === "en" ? "TIME (s)" : lang === "ja" ? "時間 (秒)" : "时间轴 (秒)";
  let ticksSvg = `<text x="12" y="${rulerY + 14}" fill="var(--muted-foreground)" font-size="10.5" font-family="JetBrains Mono, monospace">${escHtml(timeHeader)}</text>`;
  for (let s = 0; s <= maxT; s++) {
    const x = xOf(s);
    const isMajor = s % 5 === 0;
    ticksSvg += `
      <line x1="${x}" y1="${rulerY + 18}" x2="${x}" y2="${height - 8}" stroke="var(--border)" stroke-opacity="${isMajor ? "0.85" : "0.45"}" stroke-dasharray="${isMajor ? "none" : "2,4"}" stroke-width="${isMajor ? "1.1" : "0.75"}" />
      <text x="${x}" y="${rulerY + 13}" text-anchor="middle" fill="${isMajor ? "var(--foreground)" : "var(--muted-foreground)"}" font-size="10.5" font-weight="${isMajor ? "700" : "500"}" font-family="JetBrains Mono, monospace">${s}s</text>
    `;
  }

  // Agent Tracks
  let tracksSvg = "";
  activeMembers.forEach((m, mIdx) => {
    const y = topPad + mIdx * trackH;
    const h = trackH - 4;
    const col = trackColors[mIdx % 3];
    const headerTitle = tr(`${m.slotIdx + 1}号 · ${m.ch.n}`);
    const roleSub = tr(`${m.ch.e} · ${m.ch.p} · M${m.m}`);

    tracksSvg += `
      <rect x="0" y="${y}" width="${width}" height="${h}" rx="6" fill="var(--card)" opacity="0.72" />
      <rect x="0" y="${y}" width="${leftPad - 8}" height="${h}" rx="6" fill="var(--card-elev)" stroke="var(--card-border)" stroke-width="1" />
      <rect x="0" y="${y + 5}" width="3" height="${h - 10}" rx="1.5" fill="${col}" />
      <text x="11" y="${y + 18}" fill="var(--foreground)" font-size="12" font-weight="700">${escHtml(fitSvgLabel(headerTitle, leftPad - 16, 12))}</text>
      <text x="11" y="${y + 33}" fill="var(--muted-foreground)" font-size="10.5" font-family="JetBrains Mono, monospace">${escHtml(fitSvgLabel(roleSub, leftPad - 16, 10.5))}</text>
    `;
  });

  // Precompute next solid block X on the SAME track so labels never collide
  const indexedBlocks = blocks.map((b, idx) => {
    const mIdx = activeMembers.findIndex((m) => m.ch.id === b.cid);
    const rowIdx = mIdx >= 0 ? mIdx : 0;
    return { b, idx, rowIdx, xStart: xOf(b.startSec) };
  });

  const nextSameRowX = new Map<number, number>();
  for (let r = 0; r < activeMembers.length; r++) {
    const rowItems = indexedBlocks
      .filter((it) => it.rowIdx === r)
      .sort((a, b) => a.xStart - b.xStart || a.idx - b.idx);
    for (let i = 0; i < rowItems.length; i++) {
      const nextX = i + 1 < rowItems.length ? rowItems[i + 1].xStart : width - rightPad;
      nextSameRowX.set(rowItems[i].idx, nextX);
    }
  }

  let tailsLayerSvg = "";
  let solidsLayerSvg = "";

  indexedBlocks.forEach(({ b, idx, rowIdx, xStart }) => {
    const y = topPad + rowIdx * trackH + 6;
    const h = trackH - 16; // 30px
    const wOn = Math.max(8, b.swapDur * pxPerSec);
    const linger = Math.max(0, b.totalDur - b.swapDur);
    const wLinger = Math.max(0, linger * pxPerSec);
    const isSel = b.id === selectedId;
    const baseCol = trackColors[rowIdx % 3];
    const bTele = tl?.blockTelemetryById?.[b.id] || b;
    const bTruncPct = Number(bTele._truncPct ?? b._truncPct ?? 0);
    const bEnergyOk = bTele._energyOk ?? b._energyOk;
    const bDecibelOk = bTele._decibelOk ?? b._decibelOk;
    const hasResWarn = bEnergyOk === false || bDecibelOk === false;
    const isDanger = (b.safety === "unsafe_exposed" && linger > 0.1) || bTruncPct > 0.03 || hasResWarn;
    const tailStroke = isDanger ? "#ff3e3e" : baseCol;
    const hatchId = isDanger ? "tlHatchDanger" : `tlHatch${rowIdx % 3}`;

    const rawShort = String(b.label || "").replace(/^.+·/, "");
    const cleanText = tr(rawShort);
    const fullTip = tr(
      `${b.label} | ${b.startSec}s -> +${b.swapDur}s / ${b.totalDur}s | 脱手并行 ${linger.toFixed(2)}s${
        bTruncPct > 0.03 ? ` | 早切截断 -${(bTruncPct * 100).toFixed(0)}%` : ""
      }${bEnergyOk === false ? " | 能量断档" : ""}${bDecibelOk === false ? " | 喧响不足" : ""}`
    );

    // 1. Off-field parallel tail rendered in bottom layer so later solid blocks sit cleanly on top
    if (wLinger > 2) {
      tailsLayerSvg += `
        <g data-tl-pick="${escHtml(b.id)}" style="cursor:pointer;">
          <rect
            x="${(xStart + wOn).toFixed(1)}"
            y="${y + 3}"
            width="${wLinger.toFixed(1)}"
            height="${h - 6}"
            rx="4"
            fill="url(#${hatchId})"
            stroke="${tailStroke}"
            stroke-opacity="0.68"
            stroke-dasharray="${isDanger ? "3,2" : "4,3"}"
            stroke-width="1.1"
          />
          <title>${escHtml(fullTip)}</title>
        </g>
      `;
    }

    // 2. Compute safe non-overlapping label budget
    const nextX = nextSameRowX.get(idx) ?? width - rightPad;
    const gapToNext = Math.max(0, nextX - xStart - 4);
    const extendIntoTail = wOn < 58 && wLinger > 14 && gapToNext > wOn + 12;
    const availLabelPx = extendIntoTail
      ? Math.min(wOn + wLinger - 4, gapToNext)
      : Math.min(wOn, gapToNext);
    const fitted = fitSvgLabel(cleanText, availLabelPx, 11);

    const clipId = `tlBlkClip_${idx}`;
    defsSvg += `<clipPath id="${clipId}"><rect x="${xStart.toFixed(1)}" y="${y}" width="${Math.max(0, availLabelPx).toFixed(1)}" height="${h}" rx="5" /></clipPath>`;

    const textBackdropW =
      extendIntoTail && fitted
        ? Math.min(availLabelPx - 2, estimateSvgTextPx(fitted, 11) + 12)
        : 0;

    solidsLayerSvg += `
      <g class="tl-blk-g" data-tl-pick="${escHtml(b.id)}" style="cursor:pointer;">
        <rect
          x="${xStart.toFixed(1)}"
          y="${y}"
          width="${wOn.toFixed(1)}"
          height="${h}"
          rx="5"
          fill="${baseCol}"
          stroke="${isSel ? "#ffe01b" : hasResWarn ? "#ff3e3e" : "rgba(255,255,255,0.18)"}"
          stroke-width="${isSel ? "1.8" : hasResWarn ? "1.5" : "0.8"}"
        />
        ${
          fitted
            ? `
          <g clip-path="url(#${clipId})" pointer-events="none">
            ${
              textBackdropW > wOn
                ? `<rect x="${(xStart + 2).toFixed(1)}" y="${y + 5}" width="${textBackdropW.toFixed(1)}" height="${h - 10}" rx="4" fill="#0b0b0b" fill-opacity="0.88" />`
                : ""
            }
            <text x="${(xStart + 6).toFixed(1)}" y="${y + 19}" fill="#f4f6f9" font-size="11" font-weight="600">${escHtml(fitted)}</text>
          </g>
        `
            : ""
        }
        <title>${escHtml(fullTip)}</title>
      </g>
    `;
  });

  // Boss Daze Curve & Anomaly/Disorder Event Track
  let bossPhysicsSvg = "";
  {
    const by = bossTrackY;
    const bh = bossTrackH - 4; // 32px
    const bossTitle = tr("首领失衡与异常");
    const bossSub = tl.autoStunTriggered
      ? tr(`失衡 ${tl.autoStunStartSec.toFixed(1)}s${tl.totalizeTriggered ? " · 决算" : ""}`)
      : tr(`破韧 ${((tl.dazeFillRatio || 0) * 100).toFixed(0)}%`);

    bossPhysicsSvg += `
      <rect x="0" y="${by}" width="${width}" height="${bh}" rx="6" fill="var(--card)" opacity="0.68" />
      <rect x="0" y="${by}" width="${leftPad - 8}" height="${bh}" rx="6" fill="var(--card-elev)" stroke="var(--card-border)" stroke-width="1" />
      <rect x="0" y="${by + 5}" width="3" height="${bh - 10}" rx="1.5" fill="#d98a00" />
      <text x="11" y="${by + 14}" fill="var(--foreground)" font-size="11" font-weight="700">${escHtml(fitSvgLabel(bossTitle, leftPad - 16, 11))}</text>
      <text x="11" y="${by + 27}" fill="var(--muted-foreground)" font-size="10" font-family="JetBrains Mono, monospace">${escHtml(fitSvgLabel(bossSub, leftPad - 16, 10))}</text>
    `;

    const curve = Array.isArray(tl.dazeCurve) ? tl.dazeCurve : [];
    if (curve.length >= 2) {
      const plotTop = by + 5;
      const plotBot = by + bh - 4;
      const plotH = plotBot - plotTop;
      const pts = curve.map((pt: any) => {
        const px = xOf(Math.min(maxT, pt.t));
        const py = plotBot - Math.max(0, Math.min(1, pt.dazePct)) * plotH;
        return `${px.toFixed(1)},${py.toFixed(1)}`;
      });
      const firstX = xOf(curve[0].t).toFixed(1);
      const lastX = xOf(Math.min(maxT, curve[curve.length - 1].t)).toFixed(1);
      bossPhysicsSvg += `
        <polygon points="${firstX},${plotBot.toFixed(1)} ${pts.join(" ")} ${lastX},${plotBot.toFixed(1)}" fill="#d98a00" fill-opacity="0.20" />
        <polyline points="${pts.join(" ")}" fill="none" stroke="#d98a00" stroke-width="1.6" />
      `;
    }

    // Anomaly & Disorder Event Markers
    const disTimes = new Set([
      ...(tl.disorderEvents || []).map((d: any) => Number(d.t.toFixed(2))),
      ...(tl.vortexEvents || []).map((v: any) => Number(v.t.toFixed(2)))
    ]);
    let lastMarkerEndX = leftPad - 10;

    (tl.anomEvents || []).forEach((ae: any) => {
      if (disTimes.has(Number(ae.t.toFixed(2)))) return; // Disorder/Vortex marker already renders at this timestamp
      const ax = xOf(Math.min(maxT, ae.t));
      const tag = tr(ae.barZh);
      const wTag = Math.max(30, estimateSvgTextPx(tag, 9.5) + 10);
      bossPhysicsSvg += `<line x1="${ax.toFixed(1)}" y1="${by + 2}" x2="${ax.toFixed(1)}" y2="${by + bh - 2}" stroke="#9a6bff" stroke-width="1.4" />`;
      if (ax >= lastMarkerEndX + 3) {
        bossPhysicsSvg += `
          <g>
            <rect x="${(ax + 2).toFixed(1)}" y="${by + 8}" width="${wTag.toFixed(1)}" height="15" rx="3" fill="#4c2c92" fill-opacity="0.92" />
            <text x="${(ax + 7).toFixed(1)}" y="${by + 18.5}" fill="#f4f6f9" font-size="9.5" font-weight="600">${escHtml(tag)}</text>
            <title>${escHtml(tr(`${ae.t.toFixed(2)}s 触发异常【${ae.barZh}】 | 积蓄快照纯度 ${(ae.purity * 100).toFixed(0)}%`))}</title>
          </g>
        `;
        lastMarkerEndX = ax + 2 + wTag;
      }
    });

    let lastDisEndX = leftPad - 10;
    (tl.disorderEvents || []).forEach((de: any) => {
      const dx = xOf(Math.min(maxT, de.t));
      const isIcd = !!de.icdBlocked;
      const isPol = !!de.isPolarity;
      const col = isIcd ? "#c92a2a" : isPol ? "#5f3dc4" : "#0b7285";
      const strokeCol = isIcd ? "#ff4d4f" : isPol ? "#845ef7" : "#15aabf";
      const label = isIcd ? tr("3sCD吞没") : isPol ? tr(`极性 ${de.mvPct}%`) : tr(`紊乱 ${de.mvPct}%`);
      const wBadge = Math.max(44, estimateSvgTextPx(label, 9.5) + 12);
      const drawX = Math.max(dx + 2, lastDisEndX + 4);
      bossPhysicsSvg += `
        <g>
          <line x1="${dx.toFixed(1)}" y1="${by + 1}" x2="${dx.toFixed(1)}" y2="${by + bh - 1}" stroke="${strokeCol}" stroke-width="2" />
          <rect x="${drawX.toFixed(1)}" y="${by + 6}" width="${wBadge.toFixed(1)}" height="17" rx="4" fill="${col}" stroke="rgba(255,255,255,0.28)" stroke-width="0.8" />
          <text x="${(drawX + 6).toFixed(1)}" y="${by + 17.5}" fill="#ffffff" font-size="9.5" font-weight="700">${escHtml(label)}</text>
          <title>${escHtml(
            tr(
              isIcd
                ? `${de.t.toFixed(2)}s 紊乱撞上 3.0s 内置CD！底色【${de.underlayZh}】(剩${de.tRem.toFixed(1)}s)未能结算紊乱`
                : isPol
                ? `${de.t.toFixed(2)}s 触发【${de.ratioLabel || "极性紊乱"}】结算底色【${de.underlayZh}】(余${de.tRem.toFixed(1)}s) -> ${de.mvPct}%（不清除原异常、不占3.0s常规CD）`
                : `${de.t.toFixed(2)}s 触发【紊乱】结算底色【${de.underlayZh}】剩余 ${de.tRem.toFixed(1)}s -> 倍率 ${de.mvPct}%`
            )
          )}</title>
        </g>
      `;
      lastDisEndX = drawX + wBadge;
    });

    // Sunbringer Jinmie, Hugo Totalize, Wind Vortex & Lumiflux Luminize Settlement Markers
    let lastSettleEndX = leftPad - 10;
    (tl.settlementEvents || []).forEach((se: any) => {
      const sx = xOf(Math.min(maxT, se.t));
      const isJinmie = se.kind === "jinmie";
      const isVortex = se.kind === "vortex";
      const isLuminize = se.kind === "luminize";
      const col = isJinmie ? "#b45309" : isVortex ? "#047857" : isLuminize ? "#6d28d9" : "#0369a1";
      const strokeCol = isJinmie ? "#f59e0b" : isVortex ? "#34d399" : isLuminize ? "#c084fc" : "#38bdf8";
      const label = tr(se.label || (isJinmie ? "烬灭结算" : isVortex ? "风化涡流" : isLuminize ? "流明耀化" : "决算瞬结"));
      const wBadge = Math.max(48, estimateSvgTextPx(label, 9.5) + 12);
      const drawX = Math.max(sx - wBadge * 0.5, lastSettleEndX + 4);
      const badgeY = by + (isVortex ? 4 : Math.max(14, bh - 18));
      const canDrawBadge = drawX + wBadge <= width - rightPad - 2;
      bossPhysicsSvg += `
        <g>
          <line x1="${sx.toFixed(1)}" y1="${by + 1}" x2="${sx.toFixed(1)}" y2="${by + bh - 1}" stroke="${strokeCol}" stroke-width="2.0" stroke-dasharray="3 2" />
          ${
            canDrawBadge
              ? `
          <rect x="${Math.max(leftPad + 2, drawX).toFixed(1)}" y="${badgeY}" width="${wBadge.toFixed(1)}" height="16" rx="4" fill="${col}" stroke="rgba(255,255,255,0.35)" stroke-width="0.9" />
          <text x="${(Math.max(leftPad + 2, drawX) + 6).toFixed(1)}" y="${badgeY + 11.2}" fill="#ffffff" font-size="9.5" font-weight="700">${escHtml(label)}</text>
          `
              : ""
          }
          <title>${escHtml(tr(`${Number(se.t).toFixed(2)}s ${se.detail || se.label}`))}</title>
        </g>
      `;
      if (canDrawBadge) lastSettleEndX = Math.max(leftPad + 2, drawX) + wBadge;
    });
  }

  // Buff Coverage Lanes
  let buffSvg = "";
  if (placedBuffs.length > 0) {
    const baseBy = bossTrackY + bossTrackH + buffSectionPad;
    const buffHeader = tr("短轴拐覆盖窗");
    buffSvg += `<text x="11" y="${baseBy + 13}" fill="var(--muted-foreground)" font-size="11" font-weight="700">${escHtml(fitSvgLabel(buffHeader, leftPad - 16, 11))}</text>`;

    placedBuffs.forEach((bw: any) => {
      const bx = xOf(bw.start);
      const bwPx = Math.max(12, (Math.min(maxT, bw.end) - bw.start) * pxPerSec);
      const ly = baseBy + bw.lane * buffLaneH;
      const bClip = `tlBuffClip_${bw.idx}`;
      const bLabel = tr(String(bw.label || ""));
      const bFit = fitSvgLabel(bLabel, bwPx, 10);
      const buffFill = bw.kind === "debuff" ? "#1971c2" : bw.kind === "set" ? "#7048e8" : "#5c8c00";
      defsSvg += `<clipPath id="${bClip}"><rect x="${bx.toFixed(1)}" y="${ly}" width="${bwPx.toFixed(1)}" height="16" rx="4" /></clipPath>`;

      buffSvg += `
        <g>
          <rect x="${bx.toFixed(1)}" y="${ly}" width="${bwPx.toFixed(1)}" height="16" rx="4" fill="${buffFill}" fill-opacity="0.92" />
          ${
            bFit
              ? `<text x="${(bx + 5).toFixed(1)}" y="${ly + 11.5}" fill="#f4f6f9" font-size="10" font-weight="600" clip-path="url(#${bClip})" pointer-events="none">${escHtml(bFit)}</text>`
              : ""
          }
          <title>${escHtml(`${bLabel} (${bw.start.toFixed(1)}s – ${bw.end.toFixed(1)}s)`)}</title>
        </g>
      `;
    });
  }

  return `
    <svg data-no-i18n="1" viewBox="0 0 ${width} ${height}" width="100%" style="display:block;width:100%;height:auto;min-width:920px;">
      <defs>${defsSvg}</defs>
      ${phaseSvg}
      ${ticksSvg}
      ${tracksSvg}
      <g class="tl-tails-layer">${tailsLayerSvg}</g>
      <g class="tl-solids-layer">${solidsLayerSvg}</g>
      <g class="tl-boss-physics-layer">${bossPhysicsSvg}</g>
      ${buffSvg}
    </svg>
  `;
}

function renderSelectedBlockInspector(blk: any, activeMembers: any[], sim?: any, tl?: any) {
  const m = activeMembers.find((x) => x.ch.id === blk.cid) || activeMembers[0];
  const movePool = m ? getMovePoolForChar(m.ch, m.m ?? 0) : [];
  const cats = [
    ["basic", "普攻/蓄力"],
    ["dash", "闪反/振刀"],
    ["ex", "强化特殊技"],
    ["chain", "连携技"],
    ["ult", "终结技"],
    ["qa", "快速支援"]
  ];

  const tele = tl?.blockTelemetryById?.[blk.id] || blk;
  const eCast = Math.round(tele._energyAtCast ?? blk._energyAtCast ?? 68);
  const dCast = Math.round(tele._decibelAtCast ?? blk._decibelAtCast ?? 1950);
  const eCost = Number(blk.energyCost ?? (blk.cat === "ex" ? 50 : 0));
  const stunFracPct = Math.round((tele._realStunFrac ?? blk._realStunFrac ?? (blk.phase === "stun" ? 1 : 0)) * 100);
  const truncPct = Number(tele._truncPct ?? blk._truncPct ?? 0);
  const energyOk = tele._energyOk ?? blk._energyOk;
  const decibelOk = tele._decibelOk ?? blk._decibelOk;
  const decibelCost = tele._decibelCost ?? blk._decibelCost;
  const requiresWishCore = tele._requiresWishCore ?? blk._requiresWishCore;
  const detail = evaluateTimelineBlockDetail(blk, sim || appStore.lastSimResult, appStore.state.env, tl);

  return `
    <div class="tl-inspector">
      <div class="row" style="justify-content:space-between;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          <strong>选中动作块精调：${escHtml(blk.label)}</strong>
          ${
            truncPct > 0.03
              ? `<span class="badge b-warn">当前切人点早于收尾帧(${blk.minSwap}s)，截断丢伤 ${(truncPct * 100).toFixed(0)}%</span>`
              : `<span class="badge b-ok">完整保留脱手判定 (后台并行 ${(blk.totalDur - blk.swapDur).toFixed(2)}s)</span>`
          }
          ${
            energyOk === false
              ? `<span class="badge b-warn">能量断档 (${eCast}/${eCost})</span>`
              : decibelCost === 0 && requiresWishCore
              ? decibelOk === false
                ? `<span class="badge b-warn">愿核未就绪 (需先释放一段大)</span>`
                : `<span class="badge b-ok mono">愿核二段大 (0喧响消耗) · 实轴失衡覆盖 ${stunFracPct}%</span>`
              : decibelOk === false
              ? `<span class="badge b-warn">喧响不足 (${dCast}/3000)</span>`
              : `<span class="badge b-info mono">出手能量 ${eCast}${eCost > 0 ? `(-${eCost})` : ""} · 喧响 ${dCast} · 实轴失衡覆盖 ${stunFracPct}%</span>`
          }
        </div>
        <div class="row" style="gap:6px;">
          <button class="btn btn-xs" id="tlMoveLeftBtn">前移顺序</button>
          <button class="btn btn-xs" id="tlMoveRightBtn">后移顺序</button>
          <button class="btn btn-xs" id="tlDupBlockBtn">复制此块</button>
          <button class="btn btn-xs btn-danger" id="tlDelBlockBtn">删除此块</button>
        </div>
      </div>

      ${
        detail
          ? `
        <div class="blk-dmg-strip">
          <div class="blk-dmg-head">
            <div class="row" style="gap:8px;flex-wrap:wrap;">
              <span class="badge">${escHtml(detail.agentName)} · ${escHtml(getMoveCatLabelZh(blk.cat))}</span>
              <span class="blk-dmg-hero mono">本招预估伤害 <strong>${fmtWan(detail.blockDmg)}</strong></span>
              <span class="muted mono" style="font-size:11.5px;">占个人 <strong>${(detail.pctOfAgent * 100).toFixed(1)}%</strong> · 占全队 DPR <strong>${(detail.pctOfTeam * 100).toFixed(1)}%</strong></span>
            </div>
            <span class="muted mono" style="font-size:11px;">有效倍率 ${Math.round(detail.effMv)} / ${Math.round(detail.rawMv)}${detail.resourceFactor < 0.99 ? ` (资源折算×${detail.resourceFactor.toFixed(2)})` : ""}</span>
          </div>
          ${
            detail.settlementInfo
              ? `
            <div class="mult-pills" style="margin-top:6px;">
              <span class="mpill" style="border-color:var(--accent);"><strong>⚡ ${escHtml(detail.settlementInfo.label)}</strong>${
                detail.settlementInfo.bonusDmg > 0 ? ` · 预估结算 <strong class="mono">${fmtWan(detail.settlementInfo.bonusDmg)}</strong>` : ""
              }</span>
              <span class="mpill">${escHtml(detail.settlementInfo.detailText)}</span>
            </div>
          `
              : ""
          }
          <div class="mult-pills" style="margin-top:6px;">
            <span class="mpill">瞬时${escHtml(detail.baseLabel)}: <strong>${fmtNum(detail.baseVal)}</strong></span>
            <span class="mpill">双暴/撕裂: <strong>×${detail.critM.toFixed(3)}</strong></span>
            <span class="mpill">增伤区: <strong>×${detail.dmgM.toFixed(3)}</strong>${detail.catSpecBonus > 0.005 ? ` (含专伤+${Math.round(detail.catSpecBonus * 100)}%)` : ""}</span>
            <span class="mpill">防御区: <strong>×${detail.defM.toFixed(3)}</strong></span>
            <span class="mpill">抗性区: <strong>×${detail.resM.toFixed(3)}</strong></span>
            <span class="mpill">失衡易伤: <strong>×${detail.stunMult.toFixed(3)}</strong> (${Math.round(detail.realStunFrac * 100)}%)</span>
          </div>
          <div class="blk-buff-row">
            <span class="muted" style="font-size:11px;">本招窗口吃拐状态:</span>
            ${detail.buffs
              .map(
                (bf) =>
                  `<span class="blk-buff-chip ${bf.active ? "on" : "off"}">${bf.active ? "●" : "○"} ${escHtml(bf.label)} <span class="mono">${escHtml(bf.effectText)}</span></span>`
              )
              .join("")}
          </div>
        </div>
      `
          : ""
      }

      <div class="ws-grid-6">
        <label class="ws-field"><span>执行角色</span>
          <select id="tl_blk_cid">
            ${activeMembers.map((am) => `<option value="${escHtml(am.ch.id)}" ${am.ch.id === blk.cid ? "selected" : ""}>${am.slotIdx + 1}号 · ${escHtml(am.ch.n)}</option>`).join("")}
          </select>
        </label>
        <label class="ws-field"><span>套用招式预设模板</span>
          <select id="tl_blk_tpl">
            <option value="">-- 保持当前招式自定义 --</option>
            ${movePool.map((mv: any) => `<option value="${escHtml(mv.key)}">${escHtml(mv.label)} (${mv.totalDur}s)</option>`).join("")}
          </select>
        </label>
        <label class="ws-field"><span>招式显示名称</span><input type="text" id="tl_blk_label" value="${escHtml(blk.label)}"></label>
        <label class="ws-field"><span>伤害归属分类</span>
          <select id="tl_blk_cat">${cats.map(([k, v]) => `<option value="${k}" ${blk.cat === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        </label>
        <label class="ws-field"><span>所处失衡阶段</span>
          <select id="tl_blk_phase">
            <option value="out" ${blk.phase !== "stun" ? "selected" : ""}>失衡外破韧期</option>
            <option value="stun" ${blk.phase === "stun" ? "selected" : ""}>失衡爆发期内</option>
          </select>
        </label>
        <label class="ws-field"><span>脱手安全等级</span>
          <select id="tl_blk_safety">
            ${Object.entries(SAFETY_LABELS).map(([k, v]) => `<option value="${k}" ${blk.safety === k ? "selected" : ""}>${v as string}</option>`).join("")}
          </select>
        </label>
        <label class="ws-field"><span>起始时间 start(秒)</span><input type="number" step="0.1" min="0" id="tl_blk_start" value="${blk.startSec}"></label>
        <label class="ws-field"><span>招式总动画长(秒)</span><input type="number" step="0.05" min="0.2" id="tl_blk_tot" value="${blk.totalDur}"></label>
        <label class="ws-field"><span>最早无损切人帧(秒)</span><input type="number" step="0.05" min="0.15" id="tl_blk_min" value="${blk.minSwap}"></label>
        <label class="ws-field">
          <span>实际切人 swapDur: <strong class="mono">${blk.swapDur}s</strong></span>
          <input type="range" min="0.20" max="${blk.totalDur}" step="0.05" value="${blk.swapDur}" id="tl_blk_swap">
        </label>
        <label class="ws-field"><span>动作倍率权重 MV</span><input type="number" step="50" min="50" id="tl_blk_mv" value="${blk.mv}"></label>
        <label class="ws-field"><span>消耗能量 Cost</span><input type="number" step="5" min="0" max="120" id="tl_blk_ecost" value="${eCost}"></label>
      </div>
    </div>
  `;
}

function applyMoveTemplateToBlock(blk: any, mv: any) {
  blk.moveKey = mv.key;
  blk.label = mv.label;
  blk.cat = mv.cat;
  blk.totalDur = mv.totalDur;
  blk.minSwap = mv.minSwap;
  blk.swapDur = calcSwapSecForMove(mv, appStore.state.env.swapConfig);
  blk.mv = mv.mv;
  blk.daze = mv.daze;
  blk.anom = mv.anom;
  blk.energyCost = mv.energyCost ?? (mv.cat === "ex" ? 50 : 0);
  blk.energyGen = mv.energyGen ?? (mv.cat === "basic" ? 15 : 8);
  blk.teamEnergyGen = mv.teamEnergyGen ?? 0;
  blk.decibelGen = mv.decibelGen ?? (mv.cat === "ult" ? 0 : 280);
  blk.triggersQA = !!mv.triggersQA;
  blk.triggersPolarityDisorder = !!mv.triggersPolarityDisorder;
  blk.grantsFreeUlt = !!mv.grantsFreeUlt;
  blk.totalizesStun = mv.totalizesStun || null;
  blk.safety = mv.safety;
  blk.buffTag = mv.buffTag ? { ...mv.buffTag } : null;
}

function bindSection04Events(wrap: HTMLElement, active: any[], sim: any, tl: any) {
  const drawerEl = document.getElementById("physicsDrawerEl") as HTMLDetailsElement | null;
  drawerEl?.addEventListener("toggle", () => {
    physicsDrawerOpen = !!drawerEl.open;
  });

  const activateSwapPreset = async (pid: string) => {
    if (!pid) return;
    let regen = !appStore.state.timelineDirty;
    if (appStore.state.timelineDirty) {
      const ans = await showStudioConfirm({
        title: "保留还是重排手动排轴？",
        message: "你已手动编辑过下方的排轴动作块。切换手法预设时，是否按新预设重新生成标准轴？",
        confirmLabel: "按新预设重排标准轴",
        secondaryLabel: "仅切换手法（保留手动排轴）",
        cancelLabel: "取消"
      });
      if (ans === "cancel") return;
      regen = ans === "confirm";
    }
    pushUndoSnapshot(`切换合轴预设：${SWAP_PRESETS[pid]?.name || pid}`);
    appStore.state.env.swapMode = pid;
    appStore.state.env.swapConfig = makeDefaultSwapConfig(pid);
    appStore.state.env.timelineCoupled = false;
    if (regen) {
      ensureTimelineInitialized(true);
    } else {
      appStore.state.timelineStale = true;
      ensureTimelineInitialized(false);
    }
    refreshAllUI();
    showUndoableToast(`✓ 已切换合轴手法：${SWAP_PRESETS[pid]?.name || pid}`);
  };

  const presetGrid = wrap.querySelector<HTMLElement>(".swap-preset-grid");
  if (presetGrid) {
    presetGrid.addEventListener("click", (ev) => {
      const card = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-swap-preset]");
      if (card?.dataset.swapPreset) void activateSwapPreset(card.dataset.swapPreset);
    });
    presetGrid.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      const card = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-swap-preset]");
      if (!card?.dataset.swapPreset) return;
      ev.preventDefault();
      void activateSwapPreset(card.dataset.swapPreset);
    });
  }

  const updateSC = (mutator: (sc: any) => void) => {
    appStore.state.env.swapConfig.preset = "custom";
    mutator(appStore.state.env.swapConfig);
    if (!appStore.state.env.timelineCoupled) {
      if (appStore.state.timelineDirty) {
        appStore.state.timelineStale = true;
      } else {
        ensureTimelineInitialized(true);
      }
    }
    scheduleRefreshUI();
  };

  const bindLiveRange = (id: string, suffix: string, onCommit: (val: string) => void) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.addEventListener("input", () => {
      const strong = el.closest("label")?.querySelector("strong");
      if (strong) strong.textContent = `${el.value}${suffix}`;
    });
    el.addEventListener("change", () => onCommit(el.value));
  };

  bindLiveRange("sc_overlap", "%", (v) => updateSC((sc) => { sc.commitOverlap = clampNum(v, 0, 100, 60).value / 100.0; }));
  document.getElementById("sc_safety")?.addEventListener("change", (e: any) => updateSC((sc) => { sc.safetyPolicy = e.target.value; }));
  document.getElementById("sc_prot_chan")?.addEventListener("change", (e: any) => updateSC((sc) => { sc.protectChanneled = e.target.value === "1"; }));
  bindLiveRange("sc_weave", "%", (v) => updateSC((sc) => { sc.buffWeave = clampNum(v, 0, 100, 75).value / 100.0; }));
  document.getElementById("sc_chain")?.addEventListener("change", (e: any) => updateSC((sc) => { sc.chainTech = e.target.value; }));
  bindLiveRange("sc_parry", "", (v) => updateSC((sc) => { sc.parryCount = clampNum(v, 0, 6, 2).value; }));
  bindLiveRange("sc_cancel", "%", (v) => updateSC((sc) => { sc.cancelDensity = clampNum(v, 0, 100, 50).value / 100.0; }));
  document.getElementById("sc_prestack")?.addEventListener("change", (e: any) => updateSC((sc) => { sc.anomPrestack = e.target.value; }));
  document.getElementById("sc_decibel")?.addEventListener("change", (e: any) => updateSC((sc) => { sc.decibelSync = e.target.value; }));

  wrap.querySelectorAll<any>("[data-ws-edit-char-swap]").forEach(btn => {
    btn.addEventListener("click", () => openCustomWorkshop("chars", btn.dataset.wsEditCharSwap));
  });

  document.getElementById("tlAutoSnapChk")?.addEventListener("change", (e: any) => {
    appStore.state.autoSnapTimeline = e.target.checked;
    if (appStore.state.autoSnapTimeline) snapTimelineSequential(appStore.state.timelineBlocks);
    refreshAllUI();
  });

  document.getElementById("tlCoupleToggleBtn")?.addEventListener("click", () => {
    const next = !appStore.state.env.timelineCoupled;
    pushUndoSnapshot(next ? "开启实轴驱动" : "切回稳态合轴");
    appStore.state.env.timelineCoupled = next;
    ensureTimelineInitialized(false);
    refreshAllUI();
    showUndoableToast(
      next
        ? "✓ 已切换为「实轴驱动」：主计算器由当前甘特图实轴驱动"
        : "✓ 已切回「稳态合轴」：与强度排行 / 多队排班口径一致",
      "info"
    );
  });

  const doRegenSmartTimeline = async () => {
    if (appStore.state.timelineDirty) {
      const ans = await showStudioConfirm({
        title: "重排标准轴",
        message: "确定要按当前配队与合轴手法重新生成标准轴吗？当前手动编辑将被替换（可随时撤销）。",
        confirmLabel: "重排标准轴",
        cancelLabel: "取消"
      });
      if (ans !== "confirm") return;
    }
    pushUndoSnapshot("重排标准轴");
    ensureTimelineInitialized(true);
    refreshAllUI();
    showUndoableToast("✓ 已按当前手法重新生成标准轴");
  };

  document.getElementById("tlRegenSmartBtn")?.addEventListener("click", () => {
    void doRegenSmartTimeline();
  });
  document.getElementById("tlRegenFromBannerBtn")?.addEventListener("click", () => {
    void doRegenSmartTimeline();
  });
  document.getElementById("tlDismissStaleBtn")?.addEventListener("click", () => {
    appStore.state.timelineStale = false;
    scheduleSaveWorkspace(150);
    refreshAllUI();
  });

  document.getElementById("tlAddBlockBtn")?.addEventListener("click", () => {
    if (active.length === 0) {
      showStudioToast("请先至少上阵 1 名代理人再追加动作块", { tone: "warn" });
      return;
    }
    pushUndoSnapshot("追加排轴招式块");
    const m0 = active[0];
    const mv = getMovePoolForChar(m0.ch, m0.m ?? 0)[0];
    const last = appStore.state.timelineBlocks[appStore.state.timelineBlocks.length - 1];
    const start = last ? Number((last.startSec + last.swapDur).toFixed(2)) : 0;
    const nb: any = {
      id: "blk_" + Date.now().toString(36).slice(-5),
      slotIdx: m0.slotIdx,
      memberIdx: 0,
      cid: m0.ch.id,
      charName: m0.ch.n,
      phase: "stun",
      startSec: start
    };
    applyMoveTemplateToBlock(nb, mv);
    appStore.state.timelineBlocks.push(nb);
    appStore.state.selectedBlockId = nb.id;
    appStore.state.timelineDirty = true;
    refreshAllUI();
  });

  const bindInspectorEvents = () => {
    const blkIdx = appStore.state.timelineBlocks.findIndex(b => b.id === appStore.state.selectedBlockId);
    const blk = blkIdx >= 0 ? appStore.state.timelineBlocks[blkIdx] : appStore.state.timelineBlocks[0];
    if (!blk) return;

    const commitBlkEdit = () => {
      appStore.state.timelineDirty = true;
      if (appStore.state.autoSnapTimeline) snapTimelineSequential(appStore.state.timelineBlocks);
      refreshAllUI();
    };

    document.getElementById("tlMoveLeftBtn")?.addEventListener("click", () => {
      const idx = appStore.state.timelineBlocks.indexOf(blk);
      if (idx > 0) {
        pushUndoSnapshot("前移排轴块");
        [appStore.state.timelineBlocks[idx - 1], appStore.state.timelineBlocks[idx]] = [appStore.state.timelineBlocks[idx], appStore.state.timelineBlocks[idx - 1]];
        appStore.state.timelineDirty = true;
        snapTimelineSequential(appStore.state.timelineBlocks);
        refreshAllUI();
      }
    });
    document.getElementById("tlMoveRightBtn")?.addEventListener("click", () => {
      const idx = appStore.state.timelineBlocks.indexOf(blk);
      if (idx >= 0 && idx < appStore.state.timelineBlocks.length - 1) {
        pushUndoSnapshot("后移排轴块");
        [appStore.state.timelineBlocks[idx + 1], appStore.state.timelineBlocks[idx]] = [appStore.state.timelineBlocks[idx], appStore.state.timelineBlocks[idx + 1]];
        appStore.state.timelineDirty = true;
        snapTimelineSequential(appStore.state.timelineBlocks);
        refreshAllUI();
      }
    });
    document.getElementById("tlDupBlockBtn")?.addEventListener("click", () => {
      pushUndoSnapshot("复制排轴块");
      const idx = appStore.state.timelineBlocks.indexOf(blk);
      const copy = { ...deepClone(blk), id: "blk_" + Date.now().toString(36).slice(-5) };
      appStore.state.timelineBlocks.splice(idx + 1, 0, copy);
      appStore.state.selectedBlockId = copy.id;
      appStore.state.timelineDirty = true;
      if (appStore.state.autoSnapTimeline) snapTimelineSequential(appStore.state.timelineBlocks);
      refreshAllUI();
    });
    document.getElementById("tlDelBlockBtn")?.addEventListener("click", () => {
      if (appStore.state.timelineBlocks.length <= 1) return;
      pushUndoSnapshot(`删除排轴块：${blk.label}`);
      appStore.state.timelineBlocks = appStore.state.timelineBlocks.filter(x => x.id !== blk.id);
      appStore.state.selectedBlockId = appStore.state.timelineBlocks[0]?.id || null;
      appStore.state.timelineDirty = true;
      if (appStore.state.autoSnapTimeline) snapTimelineSequential(appStore.state.timelineBlocks);
      refreshAllUI();
      showUndoableToast(`已删除排轴块「${blk.label}」`, "info");
    });

    document.getElementById("tl_blk_cid")?.addEventListener("change", (e: any) => {
      const nc = CHAR_MAP[e.target.value];
      if (!nc) return;
      pushUndoSnapshot("修改排轴块角色");
      blk.cid = nc.id;
      blk.charName = nc.n;
      const am = active.find(x => x.ch.id === nc.id);
      const mv = getMovePoolForChar(nc, am?.m ?? 0)[0];
      applyMoveTemplateToBlock(blk, mv);
      commitBlkEdit();
    });
    document.getElementById("tl_blk_tpl")?.addEventListener("change", (e: any) => {
      const nc = CHAR_MAP[blk.cid];
      const am = active.find(x => x.ch.id === blk.cid);
      const mv = nc ? getMovePoolForChar(nc, am?.m ?? 0).find(x => x.key === e.target.value) : null;
      if (!mv) return;
      pushUndoSnapshot("套用招式模板");
      applyMoveTemplateToBlock(blk, mv);
      commitBlkEdit();
    });
    document.getElementById("tl_blk_label")?.addEventListener("change", (e: any) => { blk.label = e.target.value; appStore.state.timelineDirty = true; refreshAllUI(); });
    document.getElementById("tl_blk_cat")?.addEventListener("change", (e: any) => { blk.cat = e.target.value; appStore.state.timelineDirty = true; refreshAllUI(); });
    document.getElementById("tl_blk_phase")?.addEventListener("change", (e: any) => { blk.phase = e.target.value; appStore.state.timelineDirty = true; refreshAllUI(); });
    document.getElementById("tl_blk_safety")?.addEventListener("change", (e: any) => { blk.safety = e.target.value; appStore.state.timelineDirty = true; refreshAllUI(); });
    document.getElementById("tl_blk_start")?.addEventListener("change", (e: any) => {
      appStore.state.autoSnapTimeline = false;
      appStore.state.timelineDirty = true;
      blk.startSec = clampNum(e.target.value, 0, 120, 0).value;
      refreshAllUI();
    });
    document.getElementById("tl_blk_tot")?.addEventListener("change", (e: any) => {
      blk.totalDur = clampNum(e.target.value, 0.2, 15, 1.0).value;
      if (blk.swapDur > blk.totalDur) blk.swapDur = blk.totalDur;
      commitBlkEdit();
    });
    document.getElementById("tl_blk_min")?.addEventListener("change", (e: any) => {
      blk.minSwap = clampNum(e.target.value, 0.15, blk.totalDur || 15, 0.5).value;
      appStore.state.timelineDirty = true;
      refreshAllUI();
    });
    const swapRng = document.getElementById("tl_blk_swap") as HTMLInputElement | null;
    if (swapRng) {
      swapRng.addEventListener("input", () => {
        const strong = swapRng.closest("label")?.querySelector("strong");
        if (strong) strong.textContent = `${Number(swapRng.value).toFixed(2)}s`;
      });
      swapRng.addEventListener("change", () => {
        blk.swapDur = clampNum(swapRng.value, 0.15, blk.totalDur || 15, 0.5).value;
        commitBlkEdit();
      });
    }
    document.getElementById("tl_blk_mv")?.addEventListener("change", (e: any) => {
      blk.mv = clampNum(e.target.value, 20, 20000, 1000).value;
      appStore.state.timelineDirty = true;
      refreshAllUI();
    });
    document.getElementById("tl_blk_ecost")?.addEventListener("change", (e: any) => {
      blk.energyCost = clampNum(e.target.value, 0, 120, 0).value;
      appStore.state.timelineDirty = true;
      refreshAllUI();
    });
  };

  // Fast in-place SVG selection highlight (0.05ms instead of rebuilding a 300-node SVG string)
  const bindSvgPickEvents = () => {
    const svgWrap = wrap.querySelector<HTMLElement>("#timelineSvgWrap");
    const inspectorHost = wrap.querySelector<HTMLElement>("#tlInspectorHost");
    if (!svgWrap) return;
    svgWrap.addEventListener("click", (ev) => {
      const gEl = (ev.target as Element | null)?.closest<SVGGElement>("[data-tl-pick]");
      if (!gEl) return;
      const nextId = gEl.dataset.tlPick;
      if (!nextId || nextId === appStore.state.selectedBlockId) return;
      const prevId = appStore.state.selectedBlockId;
      appStore.state.selectedBlockId = nextId;
      const nextBlk =
        appStore.state.timelineBlocks.find((b) => b.id === nextId) ||
        appStore.state.timelineBlocks[0] ||
        null;

      if (prevId) {
        const prevRect = svgWrap.querySelector<SVGRectElement>(`[data-tl-pick="${prevId}"] rect`);
        if (prevRect) {
          prevRect.setAttribute("stroke", "none");
          prevRect.setAttribute("stroke-width", "0");
        }
      }
      const nextRect = gEl.querySelector<SVGRectElement>("rect");
      if (nextRect) {
        nextRect.setAttribute("stroke", "#ffffff");
        nextRect.setAttribute("stroke-width", "2");
      }

      if (inspectorHost) {
        runWithPreservedScroll(
          () => {
            morphContainerHtml(
              inspectorHost,
              nextBlk ? renderSelectedBlockInspector(nextBlk, active, sim, tl) : "",
              { lang: appStore.state.lang || "zh", forceActiveValue: true }
            );
            bindInspectorEvents();
          },
          { anchorEl: svgWrap, lockEls: [inspectorHost] }
        );
      }
    });
  };

  bindSvgPickEvents();
  bindInspectorEvents();
}

// ============================================================================
// Section 05: 4-in-1 Evaluation Center (Weapons, Mindscapes, +1 Gold ROI, Discs)
// ============================================================================
function getOrFetchEvalTabData(
  tab: "weapons" | "mindscapes" | "roi" | "discs",
  tSlot: number,
  wrap: HTMLElement
): any | null {
  const evalKey = `${currentSimSignature}|${tab}|${tSlot}|${tab === "weapons" ? `${appStore.state.evalARef}:${evalWepFourStarOnly ? 1 : 0}` : tab === "roi" ? `${appStore.state.evalIncludeRef ? 1 : 0}` : ""}`;
  if (evalTabMemo.has(evalKey)) {
    return evalTabMemo.get(evalKey);
  }
  if (evalTabLoadingKey !== evalKey) {
    evalTabLoadingKey = evalKey;
    const mySeq = ++evalTabReqSeq;
    const slotsSnap = deepClone(appStore.state.slots);
    const envSnap = deepClone(appStore.state.env);
    delete envSnap.timelineAnalysis;
    delete envSnap.timelineBlocks;

    const commitEvalResult = (res: any) => {
      if (mySeq !== evalTabReqSeq) return;
      if (evalTabMemo.size >= EVAL_TAB_CACHE_LIMIT) {
        const oldest = evalTabMemo.keys().next().value;
        if (oldest !== undefined) evalTabMemo.delete(oldest);
      }
      evalTabMemo.set(evalKey, res);
      evalTabLoadingKey = "";
      const curV = appStore.state.studioView || "build";
      if ((curV === "eval" || curV === "all") && appStore.state.evalTab === tab && appStore.lastSimResult) {
        const sec05Wrap = document.getElementById("sec05Body") || wrap;
        runWithPreservedScroll(
          () => {
            renderEvalTabContent(sec05Wrap, appStore.lastSimResult);
            const contentEl = sec05Wrap.querySelector<HTMLElement>("#evalTabContent");
            const lang = appStore.state.lang || "zh";
            if (contentEl && lang !== "zh") localizeDOM(contentEl, lang);
          },
          { lockEls: [sec05Wrap] }
        );
      }
    };

    void runEvalCenterTabInWorker({
      tab,
      slots: slotsSnap,
      targetSlotIdx: tSlot,
      env: envSnap,
      evalARef: appStore.state.evalARef,
      onlyFourStar: evalWepFourStarOnly,
      includeRef: appStore.state.evalIncludeRef
    })
      .then(({ result }) => commitEvalResult(result))
      .catch((err: any) => {
        if (mySeq !== evalTabReqSeq || err instanceof WorkerCancelledError) return;
        let syncRes: any;
        if (tab === "weapons") {
          syncRes = rankWeaponsForSlot(slotsSnap, tSlot, envSnap, CHAR_MAP, SC_WEPS, appStore.state.evalARef, {
            onlyFourStar: evalWepFourStarOnly
          });
        } else if (tab === "mindscapes") {
          syncRes = computeMindscapeLadder(slotsSnap, tSlot, envSnap, CHAR_MAP, SC_WEPS);
        } else if (tab === "roi") {
          syncRes = computeNextGoldROI(slotsSnap, envSnap, CHAR_MAP, SC_WEPS, appStore.state.evalIncludeRef);
        } else {
          syncRes = rankDiscSetsForSlot(slotsSnap, tSlot, envSnap, CHAR_MAP, SC_WEPS);
        }
        commitEvalResult(syncRes);
      });
  }
  return null;
}

function renderEvalTabContent(wrap: HTMLElement, sim: any) {
  const contentEl = wrap.querySelector<HTMLElement>("#evalTabContent");
  if (!contentEl) return;
  if (!sim?.slotResults?.length) {
    contentEl.innerHTML = `<div class="muted">请先上阵角色后查看评测榜单。</div>`;
    return;
  }

  if (!appStore.state.slots[appStore.state.evalSlotIdx]?.cid) {
    appStore.state.evalSlotIdx = sim.slotResults[0].slotIdx;
  }
  const tSlot = appStore.state.evalSlotIdx;
  const ch = CHAR_MAP[appStore.state.slots[tSlot]?.cid || ""];
  if (!ch) return;

  const evalLoadingHtml = `
    <div class="lb-loading-box eval-loading-inline">
      <div class="lb-spinner" aria-hidden="true"></div>
      <div>
        <div class="lb-loading-title">Worker 后台正在精算榜单…</div>
        <div class="lb-loading-sub">零主线程卡顿，计算完成后自动刷新</div>
      </div>
    </div>
  `;

  let tableHtml = "";
  if (appStore.state.evalTab === "weapons") {
    const list = getOrFetchEvalTabData("weapons", tSlot, wrap);
    if (!list) {
      tableHtml = evalLoadingHtml;
    } else {
      const maxVal = Math.max(1, list[0]?.teamDps || 1);
      const sigBaseRef = ch.sig === "14155" ? "R5" : "R1";
      tableHtml = `
      <div class="row" style="justify-content:space-between;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
        <span class="muted" style="font-size:12px;">以【${escHtml(ch.n)}】专属音擎 ${sigBaseRef} 为 100% 基准，同时评估个人伤害与全队总指标贡献：</span>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;">
          <label class="wep-opt-chk ${evalWepFourStarOnly ? "is-checked" : ""}" for="evalWep4StarChk" title="仅对比当前特性的四星(A级)音擎">
            <input type="checkbox" id="evalWep4StarChk" ${evalWepFourStarOnly ? "checked" : ""}>
            <span>仅四星(A级)</span>
          </label>
          <label style="font-size:12px;">A级音擎默认精炼:
            <select id="evalARefSel" style="width:90px;"><option value="5" ${appStore.state.evalARef === 5 ? "selected" : ""}>满精 R5</option><option value="1" ${appStore.state.evalARef === 1 ? "selected" : ""}>精1 R1</option></select>
          </label>
          <button class="btn btn-xs" id="evalNewWepBtn">+ 工坊新建自定义音擎</button>
        </div>
      </div>
      ${list.length === 0 ? `<div class="muted" style="padding:14px 4px;font-size:12px;">当前职业暂无四星(A级)音擎可对比</div>` : `
      <div class="rank-list">
        ${list.map((it: any, idx: number) => (evalWepShowAll || idx < EVAL_WEP_TOP_N || it.isCur) ? `
          <div class="rank-row has-thumb ${it.isCur ? "cur" : ""}">
            <div class="rank-idx">#${idx + 1}</div>
            ${renderWeaponThumb(it.wid, it.w.n, it.w.r, "wep-md")}
            <div class="rank-info">
              <div class="row" style="gap:6px;">
                <strong>[${it.w.r}·R${it.ref}] ${escHtml(it.w.n)}</strong>
                ${it.isSig ? `<span class="badge b-info">专属音擎</span>` : ""}
                ${it.isFree ? `<span class="badge b-ok">平民0限定金</span>` : ""}
                ${it.isCur ? `<span class="badge b-warn">当前装备</span>` : ""}
                ${it.dupAuraSuppressed ? `<span class="badge b-danger" title="同名团队被动全队不叠加，当前已由${escHtml(it.clashOwnerName || "队友")}生效">${it.clashOwnerName ? `⚠ 光环撞车·${escHtml(it.clashOwnerName)}已带` : "⚠ 光环撞车"}</span>` : ""}
                <span class="muted" style="font-size:11px;">${escHtml(it.statTxt)}</span>
              </div>
              <div class="rank-bar-bg"><div class="rank-bar-fill" style="width:${Math.min(100, (it.teamDps / maxVal) * 100).toFixed(1)}%;"></div></div>
            </div>
            <div class="rank-nums mono">
              <div>全队: <strong>${fmtNum(it.teamDps)}</strong> (${(it.teamPct * 100).toFixed(1)}%)</div>
              <div class="muted" style="font-size:11px;">个人: ${fmtNum(it.selfDmg)} (${(it.selfPct * 100).toFixed(1)}%)</div>
            </div>
            <div><button type="button" class="btn btn-xs" data-equip-wep="${escHtml(it.wid)}:${it.ref}">换装</button></div>
          </div>
        ` : "").join("")}
      </div>
      ${list.length > EVAL_WEP_TOP_N ? `
        <button type="button" class="btn btn-ghost rank-more-btn" id="evalWepMoreBtn">
          ${evalWepShowAll ? "收起，仅看前 8 名 ▲" : `展开全部 ${list.length} 把音擎 ▼`}
        </button>
      ` : ""}`}
    `;
    }
  } else if (appStore.state.evalTab === "mindscapes") {
    const ladder = getOrFetchEvalTabData("mindscapes", tSlot, wrap);
    if (!ladder) {
      tableHtml = evalLoadingHtml;
    } else {
      const maxVal = Math.max(1, ladder[ladder.length - 1]?.teamDps || 1);
      tableHtml = `
      <div class="rank-list">
        ${ladder.map((row: any) => `
          <div class="rank-row ${row.isCur ? "cur" : ""}">
            <div class="rank-idx"><strong data-no-i18n>M${row.m}</strong></div>
            <div class="rank-info">
              <div class="row" style="gap:6px;">
                <span>${escHtml(row.desc)}</span>
                ${row.isKeySpike ? `<span class="badge b-info">核心质变星魂</span>` : ""}
                ${row.isCur ? `<span class="badge b-warn">当前所处</span>` : ""}
              </div>
              <div class="rank-bar-bg"><div class="rank-bar-fill" style="width:${Math.min(100, (row.teamDps / maxVal) * 100).toFixed(1)}%;"></div></div>
            </div>
            <div class="rank-nums mono">
              <div>全队较M0: <strong>+${(row.teamGain * 100).toFixed(1)}%</strong> (本级 +${(row.stepGain * 100).toFixed(1)}%)</div>
              <div class="muted" style="font-size:11px;">个人较M0: +${(row.selfGain * 100).toFixed(1)}% · ${fmtNum(row.teamDps)}</div>
            </div>
            <div><button type="button" class="btn btn-xs" data-apply-m="${row.m}">切至M${row.m}</button></div>
          </div>
        `).join("")}
      </div>
    `;
    }
  } else if (appStore.state.evalTab === "roi") {
    const roi = getOrFetchEvalTabData("roi", tSlot, wrap);
    if (!roi) {
      tableHtml = evalLoadingHtml;
    } else {
      tableHtml = `
      <div class="row" style="justify-content:space-between;margin-bottom:8px;">
        <span class="muted" style="font-size:12px;">基于当前队伍配置，测算下一步补哪把专武或哪颗影画对全队实轴输出提升最大：</span>
        <label class="chk-pill"><input type="checkbox" id="evalIncRefChk" ${appStore.state.evalIncludeRef ? "checked" : ""}> 纳入S级音擎继续叠精炼(R1->R5)对比</label>
      </div>
      <div class="rank-list">
        ${roi.cands.map((c: any, idx: number) => {
          const roiCid = appStore.state.slots[c.apply?.idx]?.cid;
          const roiCh = roiCid ? CHAR_MAP[roiCid] : null;
          const patchWid = c.apply?.patch?.wid;
          const patchW = patchWid ? SC_WEPS[patchWid] : null;
          const thumbHtml = patchW
            ? renderWeaponThumb(patchWid, patchW.n, patchW.r, "wep-md")
            : roiCh
            ? renderAgentAvatar(roiCh.id, roiCh.n, roiCh.eb, "av-md")
            : "";
          return `
          <div class="rank-row ${thumbHtml ? "has-thumb" : ""}" data-roi-idx="${idx}">
            <div class="rank-idx">#${idx + 1}</div>
            ${thumbHtml}
            <div class="rank-info">
              <div class="row" style="gap:6px;">
                <span class="badge ${c.isZeroGold ? "b-ok" : "b-info"}">${escHtml(c.badge)}</span>
                <strong>${c.slot}号位【${escHtml(c.who)}】${escHtml(c.action)}</strong>
              </div>
              <div class="muted" style="font-size:11px;margin-top:2px;">${escHtml(c.desc)}</div>
            </div>
            <div class="rank-nums mono">
              <strong style="color:var(--primary);font-size:14px;">全队 +${(c.gain * 100).toFixed(2)}%</strong>
            </div>
            <div><button type="button" class="btn btn-xs btn-primary" data-apply-roi="${idx}">一键应用</button></div>
          </div>
        `;
        }).join("")}
      </div>
    `;
      (wrap as any)._roiCands = roi.cands;
    }
  } else if (appStore.state.evalTab === "matrix") {
    const gmKey = currentSimSignature;
    if (gmKey !== goldMatrixMemoKey) {
      const reqSeq = ++goldMatrixReqSeq;
      goldMatrixLoading = true;
      const slotsSnap = deepClone(appStore.state.slots);
      const envSnap = deepClone(appStore.state.env);
      void runGoldMatrixInWorker(slotsSnap, envSnap, { latestWins: true })
        .then(({ result }) => {
          if (reqSeq !== goldMatrixReqSeq) return;
          goldMatrixMemoKey = gmKey;
          goldMatrixMemoVal = result;
          goldMatrixLoading = false;
          const curV = appStore.state.studioView || "build";
          if ((curV === "eval" || curV === "all") && appStore.state.evalTab === "matrix") {
            const sec05Wrap = document.getElementById("sec05Body");
            if (sec05Wrap && appStore.lastSimResult) {
              runWithPreservedScroll(
                () => {
                  renderEvalTabContent(sec05Wrap, appStore.lastSimResult);
                  const lang = appStore.state.lang || "zh";
                  if (lang !== "zh") localizeDOM(sec05Wrap, lang);
                },
                { lockEls: [sec05Wrap] }
              );
            }
          }
        })
        .catch((err: any) => {
          if (reqSeq !== goldMatrixReqSeq || err instanceof WorkerCancelledError) return;
          const fallback = computeGoldMatrix(slotsSnap, envSnap, CHAR_MAP, SC_WEPS);
          goldMatrixMemoKey = gmKey;
          goldMatrixMemoVal = fallback;
          goldMatrixLoading = false;
          const curV = appStore.state.studioView || "build";
          if ((curV === "eval" || curV === "all") && appStore.state.evalTab === "matrix") {
            const sec05Wrap = document.getElementById("sec05Body");
            if (sec05Wrap && appStore.lastSimResult) {
              renderEvalTabContent(sec05Wrap, appStore.lastSimResult);
            }
          }
        });
    } else {
      goldMatrixLoading = false;
    }

    const gm = goldMatrixMemoVal;
    if (!gm && goldMatrixLoading) {
      tableHtml = `
        <div class="lb-loading-box">
          <div class="lb-spinner" aria-hidden="true"></div>
          <div>
            <div class="lb-loading-title">Worker 后台正在生成二维金数矩阵（含 1+0 / 2+0 断点与帕累托凸包）…</div>
            <div class="lb-loading-sub">零主线程卡顿，计算完成后自动呈现热力图</div>
          </div>
        </div>
      `;
    } else if (!gm) {
      tableHtml = `<div class="muted">请先上阵角色后生成金数矩阵。</div>`;
    } else {
      const isDpr = gm.metricMode === "dpr";
      const unitLabel = isDpr ? "DPR" : "DPS";
      tableHtml = `
        <div class="gm-header-bar">
          <div>
            <strong>${escHtml(gm.carryName)}${gm.mateNames.length ? ` + ${escHtml(gm.mateNames.join(" + "))}` : ""} · 二维金数矩阵 (${unitLabel})</strong>
            <div class="muted" style="font-size:11.5px;margin-top:2px;">
              横轴为队友配置、纵轴为主C配置（含 1+0 / 2+0 断点）；带 <strong class="gm-star-inline">★</strong> 为同金数最高效率前沿；<strong>点击任意格子一键套用至当前配装</strong>（耗时 ${gm.elapsedMs.toFixed(0)} ms）
            </div>
          </div>
          <div class="row" style="gap:6px;">
            ${goldMatrixLoading ? `<span class="badge b-info mono">Worker 更新中…</span>` : ""}
            <span class="badge b-info mono">当前 ${gm.currentGold} 金 · ${isDpr ? fmtWan(gm.currentDps * 20) : fmtNum(gm.currentDps)}</span>
          </div>
        </div>

        <div class="gm-table-wrap">
          <table class="gm-table">
            <thead>
              <tr>
                <th class="gm-corner">主C ╲ 队友</th>
                ${gm.cols
                  .map(
                    (col) => `
                  <th title="${escHtml(col.label)}">
                    <div class="gm-col-title">${escHtml(col.shortLabel)}</div>
                    <div class="gm-col-sub">${escHtml(col.subLabel)}</div>
                  </th>
                `
                  )
                  .join("")}
              </tr>
            </thead>
            <tbody>
              ${gm.rows
                .map(
                  (row, rIdx) => `
                <tr>
                  <th class="gm-row-head" title="${escHtml(row.subLabel)}">
                    <div class="gm-row-title">${escHtml(row.shortLabel)}</div>
                    <div class="gm-row-sub">${escHtml(row.subLabel)}</div>
                  </th>
                  ${gm.grid[rIdx]
                    .map((cell, cIdx) => {
                      const valStr = isDpr ? fmtWan(cell.teamDpr) : fmtWan(cell.teamActualDps);
                      const pctStr = cell.gainVsBase >= 0.001 ? `+${(cell.gainVsBase * 100).toFixed(0)}%` : "基准";
                      const alpha = (0.06 + cell.heatRatio * 0.42).toFixed(3);
                      return `
                        <td class="gm-cell ${cell.isCurrent ? "is-cur" : ""} ${cell.isPareto ? "is-pareto" : ""}" style="--gm-heat:${alpha};">
                          <button type="button" class="gm-cell-btn" data-gm-cell="${rIdx}:${cIdx}" title="${escHtml(`${cell.summaryText} | ${cell.totalGold}金 | DPS ${fmtNum(cell.teamActualDps)} | DPR ${fmtWan(cell.teamDpr)}（点击一键套用）`)}">
                            <div class="gm-cell-top">
                              <span class="gm-gold-tag mono">${cell.totalGold}金</span>
                              ${cell.isCurrent ? `<span class="gm-cur-tag">当前</span>` : cell.isPareto ? `<span class="gm-star-tag" title="同金数最优前沿">★</span>` : ""}
                            </div>
                            <div class="gm-cell-val mono">${valStr}</div>
                            <div class="gm-cell-pct mono">${pctStr}</div>
                          </button>
                        </td>
                      `;
                    })
                    .join("")}
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>

        ${
          gm.goldPath.length > 1
            ? `
          <div class="gm-path-box">
            <div class="sec-mini-title" style="margin-bottom:6px;">最优加金效率前沿路径（带「效率凸包」为高性价比停手断点 · 点击直接套用）</div>
            <div class="gm-path-strip">
              ${gm.goldPath
                .map(
                  (node, pIdx) => `
                <button type="button" class="gm-path-chip ${node.isCurrent ? "is-cur" : ""} ${node.isConvexHull ? "is-hull" : ""}" data-gm-path="${pIdx}" title="${node.isConvexHull && pIdx > 0 && node.hullGainPerGold ? `上凸包高性价比断点（相对上一凸包每金 +${(node.hullGainPerGold * 100).toFixed(1)}%）` : "点击一键套用此金数档位"}">
                  <div class="row" style="justify-content:space-between;gap:6px;">
                    <span class="row" style="gap:4px;">
                      <span class="badge ${node.isCurrent ? "b-warn" : "b-info"} mono">${node.totalGold}金</span>
                      ${node.isConvexHull && pIdx > 0 ? `<span class="badge b-ok">效率凸包</span>` : ""}
                    </span>
                    <strong class="mono">${isDpr ? fmtWan(node.teamDps * 20) : fmtWan(node.teamDps)}</strong>
                  </div>
                  <div class="gm-path-lbl">${escHtml(node.rowLabel)} / ${escHtml(node.colLabel)}</div>
                  <div class="muted mono" style="font-size:10.5px;">
                    ${pIdx === 0 ? "起步基准" : `较上档 +${(node.gainVsPrev * 100).toFixed(1)}% (每金 +${(node.marginalPerGold * 100).toFixed(1)}%)`}
                  </div>
                </button>
              `
                )
                .join("")}
            </div>
          </div>
        `
            : ""
        }
      `;
      (wrap as any)._goldMatrix = gm;
    }
  } else {
    const dList = getOrFetchEvalTabData("discs", tSlot, wrap);
    if (!dList) {
      tableHtml = evalLoadingHtml;
    } else {
      const maxVal = Math.max(1, dList[0]?.teamDps || 1);
      tableHtml = `
      <div class="rank-list">
        ${dList.map((d: any, idx: number) => `
          <div class="rank-row has-thumb ${appStore.state.slots[tSlot]?.fourPc === d.fourPc ? "cur" : ""}">
            <div class="rank-idx">#${idx + 1}</div>
            ${renderDiscVinyl(d.fourPc, d.name, "disc-md")}
            <div class="rank-info">
              <div class="row" style="gap:6px;">
                <strong>【${escHtml(d.name)}】4件套</strong>
                ${appStore.state.slots[tSlot]?.fourPc === d.fourPc ? `<span class="badge b-warn">当前穿戴</span>` : ""}
              </div>
              <div class="muted" style="font-size:11px;">${escHtml(d.d4Desc || "")}</div>
              <div class="rank-bar-bg"><div class="rank-bar-fill" style="width:${Math.min(100, (d.teamDps / maxVal) * 100).toFixed(1)}%;"></div></div>
            </div>
            <div class="rank-nums mono">
              <div>全队: <strong>${fmtNum(d.teamDps)}</strong> (${((d.teamDps / maxVal) * 100).toFixed(1)}%)</div>
              <div class="muted" style="font-size:11px;">个人: ${fmtNum(d.selfDmg)}</div>
            </div>
            <div><button type="button" class="btn btn-xs" data-equip-fourpc="${escHtml(d.fourPc)}">换此套装</button></div>
          </div>
        `).join("")}
      </div>
    `;
    }
  }

  const prevGmScrollLeft = contentEl.querySelector<HTMLElement>(".gm-table-wrap")?.scrollLeft || 0;
  contentEl.innerHTML = tableHtml;
  if (prevGmScrollLeft > 0) {
    const nextGmWrap = contentEl.querySelector<HTMLElement>(".gm-table-wrap");
    if (nextGmWrap) nextGmWrap.scrollLeft = prevGmScrollLeft;
  }

  const rerenderContentStable = (anchorEl?: HTMLElement | null) => {
    runWithPreservedScroll(
      () => {
        renderEvalTabContent(wrap, sim);
        localizeDOM(contentEl, appStore.state.lang || "zh");
      },
      { anchorEl, lockEls: [contentEl] }
    );
  };

  contentEl.querySelector("#evalWep4StarChk")?.addEventListener("change", (e: any) => {
    evalWepFourStarOnly = Boolean(e.target.checked);
    rerenderContentStable(e.target);
  });
  contentEl.querySelector("#evalARefSel")?.addEventListener("change", (e: any) => {
    appStore.state.evalARef = Number(e.target.value);
    rerenderContentStable(e.target);
  });
  contentEl.querySelector("#evalNewWepBtn")?.addEventListener("click", () => openCustomWorkshop("weps"));
  contentEl.querySelector("#evalIncRefChk")?.addEventListener("change", (e: any) => {
    appStore.state.evalIncludeRef = e.target.checked;
    rerenderContentStable(e.target);
  });
  contentEl.querySelector("#evalWepMoreBtn")?.addEventListener("click", (e: any) => {
    evalWepShowAll = !evalWepShowAll;
    rerenderContentStable(e.currentTarget);
  });

  const applyMatrixPatches = (patches: Array<{ idx: number; m: number; wid: string; ref: number }>, label?: string) => {
    pushUndoSnapshot(label ? `套用金数配置 (${label})` : "套用金数配置");
    for (const p of patches) {
      const sl = appStore.state.slots[p.idx];
      if (!sl) continue;
      sl.m = p.m;
      sl.wid = p.wid;
      sl.ref = p.ref;
    }
    refreshAllUI();
    showUndoableToast(label ? `✓ 已套用金数配置：${label}` : "✓ 已套用金数配置", "ok");
  };

  contentEl.querySelectorAll<HTMLButtonElement>("[data-gm-cell]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const gm = (wrap as any)._goldMatrix;
      if (!gm) return;
      const [rStr, cStr] = (btn.dataset.gmCell || "0:0").split(":");
      const cell = gm.grid?.[Number(rStr)]?.[Number(cStr)];
      if (cell) applyMatrixPatches(cell.patches, `${cell.totalGold}金 (${cell.summaryText})`);
    });
  });

  contentEl.querySelectorAll<HTMLButtonElement>("[data-gm-path]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const gm = (wrap as any)._goldMatrix;
      const node = gm?.goldPath?.[Number(btn.dataset.gmPath)];
      if (node) applyMatrixPatches(node.patches, `${node.totalGold}金 (${node.rowLabel} / ${node.colLabel})`);
    });
  });

  contentEl.querySelectorAll<any>("[data-equip-wep]").forEach(btn => {
    btn.addEventListener("click", () => {
      const [wid, rStr] = btn.dataset.equipWep.split(":");
      pushUndoSnapshot(`更换${tSlot + 1}号位音擎`);
      appStore.state.slots[tSlot].wid = wid;
      appStore.state.slots[tSlot].ref = Number(rStr);
      refreshAllUI();
      showUndoableToast(`✓ 已为 ${tSlot + 1} 号位装备 ${SC_WEPS[wid]?.n || wid} R${rStr}`, "ok");
    });
  });
  contentEl.querySelectorAll<any>("[data-apply-m]").forEach(btn => {
    btn.addEventListener("click", () => {
      const mVal = Number(btn.dataset.applyM);
      pushUndoSnapshot(`切换${tSlot + 1}号位影画至 M${mVal}`);
      appStore.state.slots[tSlot].m = mVal;
      refreshAllUI();
      showUndoableToast(`✓ 已将 ${tSlot + 1} 号位影画设为 M${mVal}`, "ok");
    });
  });
  contentEl.querySelectorAll<any>("[data-apply-roi]").forEach(btn => {
    btn.addEventListener("click", () => {
      const cand = (wrap as any)._roiCands?.[Number(btn.dataset.applyRoi)];
      if (!cand) return;
      pushUndoSnapshot(`套用加金建议 (${cand.title || "ROI"})`);
      Object.assign(appStore.state.slots[cand.apply.idx], cand.apply.patch);
      refreshAllUI();
      showUndoableToast(`✓ 已套用加金方案：${cand.title || ""}`, "ok");
    });
  });
  contentEl.querySelectorAll<any>("[data-equip-fourpc]").forEach(btn => {
    btn.addEventListener("click", () => {
      const setKey = btn.dataset.equipFourpc;
      pushUndoSnapshot(`更换${tSlot + 1}号位4件套`);
      appStore.state.slots[tSlot].fourPc = setKey;
      if (appStore.state.slots[tSlot].buildMode === "pieces") appStore.state.slots[tSlot].buildMode = "auto";
      refreshAllUI();
      showUndoableToast(`✓ 已为 ${tSlot + 1} 号位更换 4 件套`, "ok");
    });
  });
}

function renderSection05EvalCenter(sim) {
  const wrap = document.getElementById("sec05Body");
  if (!wrap) return;
  const curView = appStore.state.studioView || "build";
  if (curView !== "eval" && curView !== "all") return;
  if (sim.activeCount === 0) {
    wrap.innerHTML = `<div class="muted">请先上阵角色后查看音擎/影画/金数ROI/金数矩阵/套装排行。</div>`;
    return;
  }

  if (!appStore.state.slots[appStore.state.evalSlotIdx]?.cid) {
    appStore.state.evalSlotIdx = sim.slotResults[0].slotIdx;
  }
  const tSlot = appStore.state.evalSlotIdx;

  const evalTabs = [
    { id: "weapons", label: "音擎天梯" },
    { id: "mindscapes", label: "影画 M0~M6" },
    { id: "roi", label: "下一金 ROI" },
    { id: "matrix", label: "金数矩阵 DPS" },
    { id: "discs", label: "4件套横评" }
  ];

  const prevGmScrollLeft = wrap.querySelector<HTMLElement>(".gm-table-wrap")?.scrollLeft || 0;

  wrap.innerHTML = `
    <div class="row" id="evalControlsBar" style="justify-content:space-between;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
      <div class="pill-bar">
        <span style="font-size:12px;font-weight:700;margin-right:4px;">评测目标槽位:</span>
        ${sim.slotResults.map((r: any) => `<button type="button" class="pill pill-with-av ${tSlot === r.slotIdx ? "active" : ""}" aria-pressed="${tSlot === r.slotIdx}" data-eval-slot="${r.slotIdx}">${renderAgentAvatar(r.ch.id, r.ch.n, r.ch.eb, "av-2xs")}<span>${r.slotIdx + 1}号位 · ${escHtml(r.ch.n)}</span></button>`).join("")}
      </div>
      <div class="ws-tabs" role="tablist" aria-label="评测榜单类型" style="margin:0;">
        ${evalTabs.map(t => `<button type="button" role="tab" aria-selected="${appStore.state.evalTab === t.id ? "true" : "false"}" class="tab-btn ${appStore.state.evalTab === t.id ? "active" : ""}" data-eval-tab="${t.id}">${escHtml(t.label)}</button>`).join("")}
      </div>
    </div>
    <div id="evalTabContent"></div>
  `;

  bindTablistKeyboard(wrap.querySelector<HTMLElement>('.ws-tabs[role="tablist"]'));
  renderEvalTabContent(wrap, sim);
  if (prevGmScrollLeft > 0) {
    const nextGmWrap = wrap.querySelector<HTMLElement>(".gm-table-wrap");
    if (nextGmWrap) nextGmWrap.scrollLeft = prevGmScrollLeft;
  }

  const contentEl = wrap.querySelector<HTMLElement>("#evalTabContent");

  wrap.querySelectorAll<HTMLButtonElement>("[data-eval-slot]").forEach((b) => {
    b.addEventListener("click", () => {
      const nextSlot = Number(b.dataset.evalSlot);
      if (nextSlot === appStore.state.evalSlotIdx) return;
      appStore.state.evalSlotIdx = nextSlot;
      runWithPreservedScroll(
        () => {
          wrap.querySelectorAll<HTMLButtonElement>("[data-eval-slot]").forEach((btn) => {
            const act = Number(btn.dataset.evalSlot) === nextSlot;
            btn.classList.toggle("active", act);
            btn.setAttribute("aria-pressed", act ? "true" : "false");
          });
          renderEvalTabContent(wrap, sim);
          if (contentEl && (appStore.state.lang || "zh") !== "zh") localizeDOM(contentEl, appStore.state.lang || "zh");
        },
        { anchorEl: b, lockEls: [contentEl] }
      );
    });
  });

  wrap.querySelectorAll<HTMLButtonElement>("[data-eval-tab]").forEach((b) => {
    b.addEventListener("click", () => {
      const nextTab = (b.dataset.evalTab || "weapons") as typeof appStore.state.evalTab;
      if (nextTab === appStore.state.evalTab) return;
      appStore.state.evalTab = nextTab;
      runWithPreservedScroll(
        () => {
          wrap.querySelectorAll<HTMLButtonElement>("[data-eval-tab]").forEach((btn) => {
            const isSel = btn.dataset.evalTab === nextTab;
            btn.classList.toggle("active", isSel);
            btn.setAttribute("aria-selected", isSel ? "true" : "false");
          });
          renderEvalTabContent(wrap, sim);
          if (contentEl && (appStore.state.lang || "zh") !== "zh") localizeDOM(contentEl, appStore.state.lang || "zh");
        },
        { anchorEl: b, lockEls: [contentEl] }
      );
    });
  });
}

// ============================================================================
// Section 06: Endgame Boss Cycle Archives, Stage Buffs & 7-Element Enemy Matrix
// ============================================================================
const STAGE_BUFF_SHORT_LABEL: Record<string, string> = {
  da_34_armorer: "淬火",
  da_34_encircle: "环缭",
  da_34_blazing: "炽灭",
  da_342_pierce: "攻砭",
  da_342_ruinveil: "墟湮",
  da_342_surge: "逆涌",
  da_343_peak: "尖峰",
  da_343_ionize: "电离",
  da_343_blaze: "焰绽",
  da_34_elec_anom: "电异常紊乱",
  shiyu_333_r1: "瞬风裂界",
  shiyu_333_r2: "炎霆焚星",
  shiyu_333_r3: "灵域碎壁",
  shiyu_341_r1: "锋御火穿",
  shiyu_341_r2: "异常暴击",
  shiyu_341_r3: "强攻风伤",
  shiyu_342_r1: "雷殛崩序",
  shiyu_342_r2: "极炎烬狱",
  shiyu_342_r3: "寂灭生息",
  shiyu_343_r1: "长驱直入",
  shiyu_343_r2: "幻变光华",
  shiyu_343_r3: "凌风振槁"
};

function computeBossCardSimCached(bp: EndgameBossPreset, squadSig: string): CachedBossSim {
  const env = appStore.state.env;
  const activePreset = resolveMatchedEndgamePreset(env);
  const isActive = activePreset?.id === bp.id;

  if (isActive && appStore.lastSimResult) {
    const chosenStageId = bp.allowedStageIds?.includes(env.stageId) ? env.stageId : bp.stageId;
    return {
      chosenStageId,
      teamActualDps: appStore.lastSimResult.teamActualDps,
      da3MinTotal: appStore.lastSimResult.da3MinTotal,
      teamDpr: appStore.lastSimResult.teamDpr,
      cycleSec: appStore.lastSimResult.cycleSec,
      squadMeta: getSquadEndgameMeta(appStore.lastSimResult)
    };
  }

  const cacheKey = `${squadSig}|${bp.id}`;
  const hit = bossCardSimMemo.get(cacheKey);
  if (hit) return hit;

  let chosenStageId = bp.stageId;
  if (bp.allowedStageIds && bp.allowedStageIds.length > 1) {
    let bestFastScore = -1;
    for (const sid of bp.allowedStageIds) {
      const pTry = buildEnvPatchForEndgamePreset(bp, sid);
      const envTry = {
        ...env,
        ...pTry,
        stageBuffs: deepClone(STAGE_BUFFS[sid] || STAGE_BUFFS.none)
      };
      const simTry = simulateTeamV2(appStore.state.slots, envTry, CHAR_MAP, SC_WEPS, {
        fastMode: true,
        skipSoloBaseline: true
      });
      const estTry = estimateEndgamePerformance(
        simTry.teamActualDps,
        simTry.da3MinTotal,
        envTry,
        getSquadEndgameMeta(simTry)
      );
      const sc = bp.mode === "da" ? estTry.daTotalScore : estTry.shiyuScore;
      if (sc > bestFastScore) {
        bestFastScore = sc;
        chosenStageId = sid;
      }
    }
  }

  const patch = buildEnvPatchForEndgamePreset(bp, chosenStageId);
  const testEnv = {
    ...env,
    ...patch,
    stageBuffs: deepClone(STAGE_BUFFS[chosenStageId] || STAGE_BUFFS.none)
  };
  const tSim = simulateTeamV2(appStore.state.slots, testEnv, CHAR_MAP, SC_WEPS, {
    fastMode: false,
    skipSoloBaseline: true
  });
  const entry: CachedBossSim = {
    chosenStageId,
    teamActualDps: tSim.teamActualDps,
    da3MinTotal: tSim.da3MinTotal,
    teamDpr: tSim.teamDpr,
    cycleSec: tSim.cycleSec,
    squadMeta: getSquadEndgameMeta(tSim)
  };
  if (bossCardSimMemo.size >= BOSS_CARD_CACHE_LIMIT) {
    const oldest = bossCardSimMemo.keys().next().value;
    if (oldest !== undefined) bossCardSimMemo.delete(oldest);
  }
  bossCardSimMemo.set(cacheKey, entry);
  return entry;
}

function buildBossCardPredParts(
  bp: EndgameBossPreset,
  simEntry: CachedBossSim,
  isActive: boolean
): { predHtml: string; buffChipHtml: string; chosenStageId: string } {
  const env = appStore.state.env;
  const isDummy = bp.mode === "dummy";
  const chosenStageId = simEntry.chosenStageId;
  const patch = buildEnvPatchForEndgamePreset(bp, chosenStageId);
  const testEnv = {
    ...env,
    ...patch,
    stageBuffs: deepClone(STAGE_BUFFS[chosenStageId] || STAGE_BUFFS.none)
  };
  const est = estimateEndgamePerformance(
    simEntry.teamActualDps,
    simEntry.da3MinTotal,
    testEnv,
    simEntry.squadMeta
  );

  let buffChipHtml = "";
  if (bp.allowedStageIds && bp.allowedStageIds.length > 1) {
    const shortLbl = STAGE_BUFF_SHORT_LABEL[chosenStageId] || chosenStageId;
    buffChipHtml = `<span class="eg-buff-chip" title="危局当期 3 选 1 增益，点击套用时自动同步">${isActive ? "当前增益" : "推荐增益"}：${escHtml(shortLbl)}</span>`;
  }

  let predHtml = "";
  if (isDummy) {
    predHtml = `
      <span class="mono"><strong>DPS ${fmtNum(simEntry.teamActualDps)}/s</strong></span>
      <span class="badge b-info">零弱点基准</span>
      <span class="muted mono" style="font-size:11px;">(DPR ${fmtWan(simEntry.teamDpr)} · ${(simEntry.cycleSec || 0).toFixed(1)}s/轮)</span>
    `;
  } else if (bp.mode === "da") {
    const opsTip = est.opsCappedReason ? ` title="${escHtml(est.opsCappedReason)}"` : "";
    const opsText = est.opsCappedReason ? `操作上限${est.daOpsScore}` : `含操作${est.daOpsScore}`;
    const shieldText =
      est.purpleShieldAbsorbedPct > 0.005
        ? ` · 紫盾0分吞${(est.purpleShieldAbsorbedPct * 100).toFixed(1)}%`
        : "";
    const caBadge = est.counterAssistTriggered
      ? `<span class="badge b-ok" title="${escHtml(est.counterAssistNote || "")}">角力省${est.counterAssistTimeSavedSec}s</span>`
      : "";
    const hasParryPenalty = est.mechanicPhaseBreakdown.some((p) => p.deltaSec > 0);
    const mechBadge =
      est.mechanicDowntimeSec > 0
        ? `<span class="badge ${hasParryPenalty ? "b-warn" : ""} mono" title="${escHtml(est.mechanicDowntimeSummary || "")}">机制耗${Math.round(est.mechanicDowntimeSec)}s</span>`
        : "";
    predHtml = `
      <span class="mono"><strong>${fmtNum(est.daTotalScore)} 分</strong></span>
      <span class="badge b-${est.daTierClass}">${escHtml(est.daTierLabel)}</span>
      ${caBadge}
      ${mechBadge}
      <span class="muted mono" style="font-size:11px;"${opsTip}>(打血 ${(est.daKillPct * 100).toFixed(1)}%${shieldText} · ${opsText})</span>
    `;
  } else {
    const timeTxt = est.shiyuTimedOut ? ">300s 超时" : `~${Math.round(est.shiyuClearSec)}s`;
    const caBadge = est.counterAssistTriggered
      ? `<span class="badge b-ok" title="${escHtml(est.counterAssistNote || "")}">角力省${est.counterAssistTimeSavedSec}s</span>`
      : "";
    const hasParryPenalty = est.mechanicPhaseBreakdown.some((p) => p.deltaSec > 0);
    const mechBadge =
      est.mechanicDowntimeSec > 0
        ? `<span class="badge ${hasParryPenalty ? "b-warn" : ""} mono" title="${escHtml(est.mechanicDowntimeSummary || "")}">机制耗${Math.round(est.mechanicDowntimeSec)}s</span>`
        : "";
    predHtml = `
      <span class="mono"><strong>${fmtNum(est.shiyuScore)} 分</strong></span>
      <span class="badge b-${est.shiyuGradeClass}">${escHtml(est.shiyuGradeLabel)}</span>
      ${caBadge}
      ${mechBadge}
      <span class="muted mono" style="font-size:11px;">(${timeTxt} · DPS ${fmtWan(simEntry.teamActualDps)}/s)</span>
    `;
  }
  return { predHtml, buffChipHtml, chosenStageId };
}

function getFilteredEndgameBosses(): EndgameBossPreset[] {
  return ENDGAME_BOSS_PRESETS.filter((b) => {
    if (endgameFilterTab === "ongoing") return b.status === "benchmark" || b.status === "ongoing";
    if (endgameFilterTab === "da") return b.mode === "da" && b.status === "ongoing";
    if (endgameFilterTab === "shiyu") return b.mode === "shiyu" && b.status === "ongoing";
    return b.status === "upcoming" || b.status === "archive";
  });
}

function renderEndgameBossCardsHtml(): { html: string; uncached: EndgameBossPreset[]; squadSig: string } {
  const env = appStore.state.env;
  const activePreset = resolveMatchedEndgamePreset(env);
  const elemZhMap = Object.fromEntries(ALL_ELEMENTS.map((x) => [x.eb, x.zh]));
  const filteredBosses = getFilteredEndgameBosses();
  const hasSquad = appStore.state.slots.some((s) => s?.cid && CHAR_MAP[s.cid]);
  const squadSig = computeBossCardsSquadSig();
  const uncached: EndgameBossPreset[] = [];
  const statusMeta: Record<string, { label: string; cls: string }> = {
    benchmark: { label: "常驻木桩", cls: "b-info" },
    ongoing: { label: "进行中", cls: "b-ok" },
    upcoming: { label: "下期预告", cls: "b-info" },
    archive: { label: "往期档案", cls: "" }
  };

  const html = filteredBosses
    .map((bp) => {
      const isActive = activePreset?.id === bp.id;
      const isDummy = bp.mode === "dummy";
      const st = statusMeta[bp.status] || statusMeta.archive;
      let chosenStageId = isActive && bp.allowedStageIds?.includes(env.stageId) ? env.stageId : bp.stageId;
      let buffChipHtml = "";
      let predHtml = `<span class="muted">上阵角色后预估</span>`;

      if (hasSquad) {
        const cacheKey = `${squadSig}|${bp.id}`;
        const cached = isActive && appStore.lastSimResult ? computeBossCardSimCached(bp, squadSig) : bossCardSimMemo.get(cacheKey);
        if (cached) {
          const parts = buildBossCardPredParts(bp, cached, isActive);
          predHtml = parts.predHtml;
          buffChipHtml = parts.buffChipHtml;
          chosenStageId = parts.chosenStageId;
        } else {
          uncached.push(bp);
          predHtml = `<span class="eg-pred-loading muted mono">正在推演首领表现…</span>`;
        }
      }

      const mechBanner = bp.roomMods?.mechanicSummary || bp.summaryBanner;
      const resTagsHtml =
        bp.weaknesses.length === 0 && bp.resistances.length === 0
          ? `<span class="eg-elem-tag neutral">全属性 0% 无弱点/无抗性</span>`
          : `${bp.weaknesses
              .map(
                (w) =>
                  `<span class="eg-elem-tag weak"><i class="elem-dot elem-${w}"></i>弱${elemZhMap[w] || w}</span>`
              )
              .join("")}${bp.resistances
              .map(
                (r) =>
                  `<span class="eg-elem-tag res"><i class="elem-dot elem-${r}"></i>抗${elemZhMap[r] || r}</span>`
              )
              .join("")}`;

      const clashSpecHtml = isDummy
        ? ""
        : bp.controlSkillClash === "clashable"
        ? `<span class="txt-ok" title="支持锋御/防护反制支援角力跳过控制技（约省 ${bp.clashTimeSavedSec || 7}s）">可角力</span>`
        : bp.controlSkillClash === "unclashable"
        ? `<span class="txt-warn" title="首领拥有控制技但无法反制支援角力跳过">控制技不可角力</span>`
        : bp.mode === "da"
        ? `<span class="muted" title="该首领无控制技，锋御/防护无法触发角力">不可角力</span>`
        : "";
      const baseMechInfo = isDummy ? null : resolveBossMechanicPhases(bp);
      const hasDodgeMech = Boolean(bp.mechanicPhases?.some((p) => p.kind === "dodge_sequence"));
      const parrySpecHtml = isDummy
        ? ""
        : bp.requiresChainParry
        ? `<span class="txt-warn" title="含×连携双招架机制，需队内至少 2 名招架支援角色">需×双招架</span>`
        : bp.requiresParry
        ? `<span class="txt-info" title="含连续黄光招架破盾/击落机制，需至少 1 名招架支援角色">需招架</span>`
        : hasDodgeMech
        ? `<span class="txt-info" title="含红光极限闪避反击破盾机制（全员均可触发）">红光闪反</span>`
        : "";
      const mechSpecHtml =
        baseMechInfo && baseMechInfo.totalSec > 0
          ? `<span title="${escHtml(baseMechInfo.summary || "")}">机制 ~${Math.round(baseMechInfo.totalSec)}s</span>`
          : "";

      return `
        <div class="eg-card ${isActive ? "active" : ""} ${bp.isAdversity ? "adversity" : ""} ${isDummy ? "dummy" : ""}" data-eg-card-id="${escHtml(bp.id)}">
          <div class="row" style="justify-content:space-between;gap:6px;">
            <div class="row" style="gap:4px;">
              <span class="badge ${st.cls}">${st.label}</span>
              ${bp.isAdversity ? `<span class="badge b-warn">绝境</span>` : ""}
            </div>
            <span class="muted mono" style="font-size:11px;">${escHtml(bp.dateRange)}</span>
          </div>
          <div class="eg-title">${escHtml(bp.name)}</div>
          <div class="muted" style="font-size:11px;">${escHtml(bp.cycleTag)} · ${escHtml(bp.subtitle)}</div>
          <div class="eg-specs mono">
            ${
              isDummy
                ? `<span>防御 ${bp.enemyDef}</span><span>失衡易伤 ${Math.round(bp.stunMultBase * 100)}%</span><span>失衡 ${bp.dazeThreshold} / ${bp.stunDurationBase}s</span>`
                : `<span>血量 ${fmtWan(bp.refHp)}</span><span>防御 ${bp.enemyDef}</span>`
            }
            ${bp.miasmaFactor < 0.99 ? `<span class="txt-warn">秽盾 ×${bp.miasmaFactor}</span>` : ""}
            ${bp.highAggro ? `<span class="txt-warn">红光高压</span>` : ""}
            ${parrySpecHtml}
            ${clashSpecHtml}
            ${mechSpecHtml}
          </div>
          <div class="eg-res-row">
            ${resTagsHtml}
            <span class="eg-buff-slot">${buffChipHtml}</span>
            ${isDummy ? `<span class="eg-buff-chip">无场地Buff</span>` : ""}
          </div>
          ${mechBanner ? `<div class="eg-mech-bar">${escHtml(mechBanner)}</div>` : ""}
          <div class="muted eg-note">${escHtml(bp.mechanicsNote)}</div>
          <div class="eg-foot">
            <div class="row eg-pred-slot" style="gap:5px;flex-wrap:wrap;">${predHtml}</div>
            <button type="button" class="btn btn-xs ${isActive ? "btn-primary" : "btn-tonal"}" data-apply-endgame="${escHtml(bp.id)}" data-apply-stage="${escHtml(chosenStageId)}">${isActive ? "已套用" : isDummy ? "套用木桩" : "套用首领"}</button>
          </div>
        </div>
      `;
    })
    .join("");

  return { html, uncached, squadSig };
}

function hydrateUncachedBossCards(gridEl: HTMLElement | null, uncached: EndgameBossPreset[], squadSig: string): void {
  if (!gridEl || uncached.length === 0) return;
  const mySeq = ++bossHydrationSeq;
  void (async () => {
    for (const bp of uncached) {
      await yieldAfterPaint();
      const curV = appStore.state.studioView || "build";
      if (mySeq !== bossHydrationSeq || (curV !== "env" && curV !== "all") || computeBossCardsSquadSig() !== squadSig || !gridEl.isConnected) {
        return;
      }
      const simEntry = computeBossCardSimCached(bp, squadSig);
      const isActive = resolveMatchedEndgamePreset(appStore.state.env)?.id === bp.id;
      const parts = buildBossCardPredParts(bp, simEntry, isActive);
      const card = gridEl.querySelector<HTMLElement>(`[data-eg-card-id="${bp.id}"]`);
      if (!card) continue;
      const lang: LangCode = appStore.state.lang || "zh";
      const predSlot = card.querySelector<HTMLElement>(".eg-pred-slot");
      if (predSlot) morphContainerHtml(predSlot, parts.predHtml, { lang });
      const buffSlot = card.querySelector<HTMLElement>(".eg-buff-slot");
      if (buffSlot) morphContainerHtml(buffSlot, parts.buffChipHtml, { lang });
      const applyBtn = card.querySelector<HTMLButtonElement>("[data-apply-endgame]");
      if (applyBtn) applyBtn.dataset.applyStage = parts.chosenStageId;
    }
  })();
}

function applyEndgamePresetWithFeedback(bp: EndgameBossPreset, chosenStage?: string) {
  const isDummy = bp.mode === "dummy";
  pushUndoSnapshot(`${isDummy ? "套用木桩环境" : "套用首领环境"} (${bp.name})`);
  const patch = applyEndgamePresetToEnv(appStore.state.env, bp, chosenStage);
  const finalSid = patch.stageId || bp.stageId;
  appStore.state.env.stageBuffs = deepClone(STAGE_BUFFS[finalSid] || STAGE_BUFFS.none);
  refreshAllUI();
  showUndoableToast(`✓ ${isDummy ? "已套用木桩环境" : "已套用首领环境"}：${bp.name}`, "ok");
}

function bindEndgameApplyButtons(container: HTMLElement) {
  container.querySelectorAll<HTMLButtonElement>("[data-apply-endgame]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bp = ENDGAME_BOSS_PRESETS.find((x) => x.id === btn.dataset.applyEndgame);
      if (!bp) return;
      applyEndgamePresetWithFeedback(bp, btn.dataset.applyStage || bp.stageId);
    });
  });
}

function renderSection06Environment() {
  const wrap = document.getElementById("sec06Body");
  if (!wrap) return;
  const curView = appStore.state.studioView || "build";
  if (curView !== "env" && curView !== "all") return;
  const env = appStore.state.env;
  const activeBoss = resolveMatchedEndgamePreset(env);
  const resMap = env.elemResMap || makeDefaultElemResMap();
  const bossRender = renderEndgameBossCardsHtml();

  wrap.innerHTML = `
    <div class="card" style="margin-bottom:14px;">
      <div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;">
            <div class="sec-mini-title" style="margin:0;">v3.4.2 危局强袭战 &amp; 式舆第五防线首领档期档案（实时模拟当前队过本表现）</div>
            ${
              activeBoss
                ? `<span class="badge b-ok">当前已套用：${escHtml(activeBoss.name.split(/[（(]/)[0].trim())}</span>`
                : `<span class="badge b-info">当前未套用首领预设（卡片为实时预览，点击「套用首领」同步顶部输出）</span>`
            }
          </div>
          <div class="muted" style="font-size:11.5px;margin-top:2px;">内置全属性 0% 无弱点标准木桩；当期危局含 3 路试炼 + 1 路绝境（自动匹配 3 选 1 增益，绝境按 28%/39% 非线性计分）；式舆第五防线按 50,000 分制分段计时（单间 S≥25,000 / 三间 S+≥100,000），严格按职业/属性与首领机制结算。</div>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          <div class="dil-slot-switch" role="tablist" aria-label="筛选副本类型">
            <button type="button" role="tab" aria-selected="${endgameFilterTab === "ongoing" ? "true" : "false"}" class="dil-pill-btn ${endgameFilterTab === "ongoing" ? "active" : ""}" data-eg-tab="ongoing">当期/木桩 (${ENDGAME_BOSS_PRESETS.filter((b) => b.status === "benchmark" || b.status === "ongoing").length})</button>
            <button type="button" role="tab" aria-selected="${endgameFilterTab === "da" ? "true" : "false"}" class="dil-pill-btn ${endgameFilterTab === "da" ? "active" : ""}" data-eg-tab="da">当期危局 (${ENDGAME_BOSS_PRESETS.filter((b) => b.mode === "da" && b.status === "ongoing").length})</button>
            <button type="button" role="tab" aria-selected="${endgameFilterTab === "shiyu" ? "true" : "false"}" class="dil-pill-btn ${endgameFilterTab === "shiyu" ? "active" : ""}" data-eg-tab="shiyu">当期式舆 (${ENDGAME_BOSS_PRESETS.filter((b) => b.mode === "shiyu" && b.status === "ongoing").length})</button>
            <button type="button" role="tab" aria-selected="${endgameFilterTab === "other" ? "true" : "false"}" class="dil-pill-btn ${endgameFilterTab === "other" ? "active" : ""}" data-eg-tab="other">预告/往期 (${ENDGAME_BOSS_PRESETS.filter((b) => b.status === "upcoming" || b.status === "archive").length})</button>
          </div>
          <label class="row" style="gap:4px;font-size:11.5px;">
            <span>危局操作分:</span>
            <input type="number" step="500" min="0" max="5000" id="env_da_ops" value="${env.daOpsScore ?? 5000}" style="width:78px;">
          </label>
        </div>
      </div>
      <div class="eg-grid" id="egBossGrid">${bossRender.html}</div>
    </div>

    <div class="row" style="justify-content:space-between;gap:10px;margin-bottom:10px;">
      <div class="row" style="gap:8px;flex:1;">
        <span style="font-size:12px;font-weight:700;">式舆/危局场地Buff:</span>
        <select id="envStageSelect" style="flex:1;max-width:520px;">
          ${Object.values(STAGE_BUFFS).map(s => `<option value="${escHtml(s.id)}" ${env.stageId === s.id ? "selected" : ""}>${escHtml(s.name)}</option>`).join("")}
        </select>
        <button type="button" class="btn" id="envCustomStageBtn">工坊编辑/新建天气词条</button>
      </div>
      <div class="row" style="gap:6px;">
        <button type="button" class="btn btn-xs" id="envResetDummyBtn" title="一键恢复全属性0%无弱点、953防、无场地Buff的标准木桩">重置标准木桩</button>
        <button type="button" class="btn btn-xs" id="envWeakCarryBtn">设1号位弱点(-20%抗)</button>
        <button type="button" class="btn btn-xs" id="envNeutralAllBtn">全属性0%无抗</button>
        <button type="button" class="btn btn-xs" id="envResistCarryBtn">设1号位逆抗(+20%抗)</button>
      </div>
    </div>

    <div class="subbox" style="margin-bottom:10px;">
      <div style="font-size:12px;font-weight:700;margin-bottom:6px;">首领七属性独立抗性矩阵 (双属性紊乱队或跨属性副C按各自属性独立结算抗性区)：</div>
      <div class="ws-grid-7">
        ${ALL_ELEMENTS.map(el => {
          const pct = Math.round((resMap[el.eb] ?? 0) * 100);
          return `
            <label class="ws-field">
              <span><i class="elem-dot elem-${el.eb}"></i> ${el.zh}抗性%</span>
              <input type="number" step="10" min="-60" max="80" value="${pct}" data-elem-res="${el.eb}">
            </label>
          `;
        }).join("")}
      </div>
    </div>

    <div class="ws-grid-6">
      <label class="ws-field"><span>怪物基础防御(Lv.70=953)</span><input type="number" step="10" min="50" max="4000" value="${env.enemyDef}" id="env_def"></label>
      <label class="ws-field"><span>基础失衡易伤倍率%</span><input type="number" step="10" min="100" max="300" value="${Math.round(env.stunMultBase * 100)}" id="env_stun_mult"></label>
      <label class="ws-field"><span>首领失衡条上限(破韧难度)</span><input type="number" step="200" min="1500" max="10000" value="${env.dazeThreshold}" id="env_daze_th"></label>
      <label class="ws-field"><span>首领基础失衡持续秒数</span><input type="number" step="0.5" min="5" max="25" value="${env.stunDurationBase}" id="env_stun_dur"></label>
      <label class="ws-field"><span>异常积蓄抗性倍率(1.0标准)</span><input type="number" step="0.1" min="0.5" max="2.5" value="${env.anomThresholdScale}" id="env_anom_th"></label>
      <label class="ws-field"><span>紊乱引爆基准剩余秒数(0~10)</span><input type="number" step="0.5" min="0" max="10" value="${env.disorderSec}" id="env_dis_sec"></label>
      <label class="ws-field"><span>秽盾减伤折算系数(100%=无盾)</span><input type="number" step="5" min="20" max="100" value="${Math.round((env.miasmaFactor ?? 1) * 100)}" id="env_miasma"></label>
      <label class="ws-field"><span>全局默认毕业词条数</span><input type="number" step="1" min="10" max="42" value="${env.rollBudget}" id="env_rolls"></label>
      <label class="ws-field"><span>失衡占比推演模式</span>
        <select id="env_stun_mode">
          <option value="physics" ${env.stunPhysicsMode === "physics" ? "selected" : ""}>按合轴与破韧物理推演</option>
          <option value="profile" ${env.stunPhysicsMode !== "physics" ? "selected" : ""}>按角色固定经验占比</option>
        </select>
      </label>
      <label class="ws-field"><span>首领高攻击欲(检验危险合轴)</span>
        <select id="env_aggro">
          <option value="0" ${!env.highAggro ? "selected" : ""}>常规深渊环境</option>
          <option value="1" ${env.highAggro ? "selected" : ""}>高压疯狗红光环境</option>
        </select>
      </label>
      <label class="ws-field"><span>老角色潜能觉醒(Lv.6)</span>
        <select id="env_pot">
          <option value="1" ${env.potAwakening !== false ? "selected" : ""}>默认开启潜能强化</option>
          <option value="0" ${env.potAwakening === false ? "selected" : ""}>关闭潜能强化</option>
        </select>
      </label>
      <label class="ws-field"><span>月光/摇摆2件套计入初始回能</span>
        <select id="env_er2pc">
          <option value="1" ${env.er2pcCountsInit !== false ? "selected" : ""}>计入局外初始回能转模</option>
          <option value="0" ${env.er2pcCountsInit === false ? "selected" : ""}>不计入局外转模</option>
        </select>
      </label>
    </div>
  `;

  bindTablistKeyboard(wrap.querySelector<HTMLElement>('.dil-slot-switch[role="tablist"]'));
  const bossGrid = wrap.querySelector<HTMLElement>("#egBossGrid");
  if (bossGrid) {
    bindEndgameApplyButtons(bossGrid);
    hydrateUncachedBossCards(bossGrid, bossRender.uncached, bossRender.squadSig);
  }

  wrap.querySelectorAll<HTMLButtonElement>("[data-eg-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextTab = (btn.dataset.egTab as "ongoing" | "da" | "shiyu" | "other") || "ongoing";
      if (nextTab === endgameFilterTab) return;
      endgameFilterTab = nextTab;
      runWithPreservedScroll(
        () => {
          wrap.querySelectorAll<HTMLButtonElement>("[data-eg-tab]").forEach((b) => {
            const isSel = b.dataset.egTab === nextTab;
            b.classList.toggle("active", isSel);
            b.setAttribute("aria-selected", isSel ? "true" : "false");
          });
          if (bossGrid) {
            const nextRender = renderEndgameBossCardsHtml();
            bossGrid.innerHTML = nextRender.html;
            bindEndgameApplyButtons(bossGrid);
            if ((appStore.state.lang || "zh") !== "zh") localizeDOM(bossGrid, appStore.state.lang || "zh");
            hydrateUncachedBossCards(bossGrid, nextRender.uncached, nextRender.squadSig);
          }
        },
        { anchorEl: btn, lockEls: [bossGrid] }
      );
    });
  });

  const bindClampedEnvInput = (
    el: HTMLInputElement | null,
    min: number,
    max: number,
    fallback: number,
    label: string,
    onApply: (v: number) => void,
    integer = false
  ) => {
    if (!el) return;
    el.addEventListener("change", () => {
      const r = clampNum(el.value, min, max, fallback, integer);
      el.value = String(r.value);
      onApply(r.value);
      refreshAllUI();
      if (r.clamped) {
        showStudioToast(`${label} 有效范围为 ${min} ~ ${max}，已自动修正为 ${r.value}`, { tone: "warn" });
      }
    });
  };

  bindClampedEnvInput(
    document.getElementById("env_da_ops") as HTMLInputElement | null,
    0,
    5000,
    5000,
    "危局操作分",
    (v) => { appStore.state.env.daOpsScore = v; },
    true
  );

  document.getElementById("envStageSelect")?.addEventListener("change", (e: any) => {
    pushUndoSnapshot("切换场地天气 Buff");
    appStore.state.env.stageId = e.target.value;
    appStore.state.env.stageBuffs = deepClone(STAGE_BUFFS[e.target.value] || STAGE_BUFFS.none);
    refreshAllUI();
  });
  document.getElementById("envCustomStageBtn")?.addEventListener("click", () => openCustomWorkshop("presets", appStore.state.env.stageId));

  document.getElementById("envResetDummyBtn")?.addEventListener("click", () => {
    const dummy = ENDGAME_BOSS_PRESETS.find((x) => x.id === STANDARD_DUMMY_ID);
    if (!dummy) return;
    applyEndgamePresetWithFeedback(dummy);
  });
  document.getElementById("envWeakCarryBtn")?.addEventListener("click", () => {
    const eb = CHAR_MAP[appStore.state.slots[0]?.cid]?.eb;
    if (!eb) return;
    pushUndoSnapshot("设1号位弱点 (-20%抗)");
    appStore.state.env.elemResMap[eb] = -0.20;
    refreshAllUI();
  });
  document.getElementById("envNeutralAllBtn")?.addEventListener("click", () => {
    pushUndoSnapshot("重置全属性0%抗性");
    appStore.state.env.elemResMap = makeDefaultElemResMap();
    refreshAllUI();
  });
  document.getElementById("envResistCarryBtn")?.addEventListener("click", () => {
    const eb = CHAR_MAP[appStore.state.slots[0]?.cid]?.eb;
    if (!eb) return;
    pushUndoSnapshot("设1号位逆抗 (+20%抗)");
    appStore.state.env.elemResMap[eb] = 0.20;
    refreshAllUI();
  });

  wrap.querySelectorAll<HTMLInputElement>("[data-elem-res]").forEach((inp) => {
    const eb = inp.dataset.elemRes || "";
    const elZh = ALL_ELEMENTS.find((x) => x.eb === eb)?.zh || eb;
    bindClampedEnvInput(
      inp,
      -60,
      80,
      0,
      `${elZh}抗性%`,
      (v) => { appStore.state.env.elemResMap[eb] = v / 100.0; },
      false
    );
  });

  bindClampedEnvInput(
    document.getElementById("env_def") as HTMLInputElement | null,
    50,
    4000,
    953,
    "怪物基础防御",
    (v) => { appStore.state.env.enemyDef = v; },
    false
  );
  bindClampedEnvInput(
    document.getElementById("env_stun_mult") as HTMLInputElement | null,
    100,
    300,
    150,
    "基础失衡易伤倍率%",
    (v) => { appStore.state.env.stunMultBase = v / 100.0; },
    false
  );
  bindClampedEnvInput(
    document.getElementById("env_daze_th") as HTMLInputElement | null,
    1500,
    10000,
    4200,
    "首领失衡条上限",
    (v) => { appStore.state.env.dazeThreshold = v; },
    true
  );
  bindClampedEnvInput(
    document.getElementById("env_stun_dur") as HTMLInputElement | null,
    5,
    25,
    12,
    "失衡持续秒数",
    (v) => { appStore.state.env.stunDurationBase = v; },
    false
  );
  bindClampedEnvInput(
    document.getElementById("env_anom_th") as HTMLInputElement | null,
    0.5,
    2.5,
    1.0,
    "异常积蓄抗性倍率",
    (v) => { appStore.state.env.anomThresholdScale = v; },
    false
  );
  bindClampedEnvInput(
    document.getElementById("env_dis_sec") as HTMLInputElement | null,
    0,
    10,
    7.0,
    "紊乱引爆基准剩余秒数",
    (v) => { appStore.state.env.disorderSec = v; },
    false
  );
  bindClampedEnvInput(
    document.getElementById("env_miasma") as HTMLInputElement | null,
    20,
    100,
    100,
    "秽盾减伤系数%",
    (v) => {
      appStore.state.env.miasmaFactor = v / 100.0;
      delete appStore.state.env.miasmaDefBonus;
      delete appStore.state.env.miasmaDmgRed;
      delete appStore.state.env.miasmaUptime;
    },
    false
  );
  bindClampedEnvInput(
    document.getElementById("env_rolls") as HTMLInputElement | null,
    10,
    42,
    28,
    "全局默认毕业词条数",
    (v) => {
      pushUndoSnapshot(`修改全局词条数为 ${v}`);
      appStore.state.env.rollBudget = v;
      appStore.state.slots.forEach((s) => { if (s) s.rolls = v; });
    },
    true
  );
  document.getElementById("env_stun_mode")?.addEventListener("change", (e: any) => { appStore.state.env.stunPhysicsMode = e.target.value; refreshAllUI(); });
  document.getElementById("env_aggro")?.addEventListener("change", (e: any) => { appStore.state.env.highAggro = e.target.value === "1"; refreshAllUI(); });
  document.getElementById("env_pot")?.addEventListener("change", (e: any) => { appStore.state.env.potAwakening = e.target.value === "1"; refreshAllUI(); });
  document.getElementById("env_er2pc")?.addEventListener("change", (e: any) => { appStore.state.env.er2pcCountsInit = e.target.value === "1"; refreshAllUI(); });
}

// ============================================================================
// Global Topbar Bindings & Bootstrapping
// ============================================================================
export function initApp() {
  registerRefreshHandler(refreshAllUI);
  registerStorageWarningHandler((msg) => {
    showStudioToast(msg, { tone: "warn", durationMs: 6000 });
  });
  loadWorkspaceFromStorage();

  const clearShareHashFromUrl = () => {
    if (typeof history !== "undefined" && history.replaceState && typeof location !== "undefined") {
      history.replaceState(null, "", location.pathname + location.search);
    }
  };

  let pendingShareCode: string | null = null;

  const handleIncomingShareCode = async (code: string, isInitialLoad = false) => {
    clearShareHashFromUrl();
    const preview = previewShareCode(code);
    if (!preview) {
      showStudioToast("分享链接无效或已损坏", { tone: "error" });
      return;
    }
    const shouldAskConfirm = !isInitialLoad || hasLoadedSavedWorkspace();
    if (shouldAskConfirm) {
      const choice = await showStudioConfirm({
        title: "载入分享配队？",
        message: "检测到分享链接，载入后将替换当前配队、环境与轴参数（支持一键撤销）。",
        details: `分享队伍：${preview.teamNames} · 场地：${preview.stageName}`,
        confirmLabel: "直接载入（可撤销）",
        secondaryLabel: "先存快照并载入",
        cancelLabel: "保留我的配置"
      });
      if (choice === "cancel") {
        showStudioToast("已保留本地配置", { tone: "info" });
        return;
      }
      if (choice === "secondary") {
        const freeIdx = appStore.state.snapshots.findIndex((x) => !x);
        const snapIdx = freeIdx >= 0 ? freeIdx : 3;
        const curSim =
          appStore.lastSimResult || simulateTeamV2(appStore.state.slots, appStore.state.env, CHAR_MAP, SC_WEPS);
        appStore.state.snapshots[snapIdx] = buildSnapshotObject(curSim);
      }
    }
    pushUndoSnapshot("载入分享链接");
    if (decodeAndApplyShareCode(code)) {
      refreshAllUI();
      showUndoableToast("✓ 已从分享链接载入配队与环境配置", "ok");
    } else {
      showStudioToast("分享链接解析失败", { tone: "error" });
    }
  };

  // Deep link: #s=<shareCode> restores shared build; #/timeline, #/diag, #/eval, #/env, #/wiki, #/enka, #/all opens view
  const applyHashView = (isInitialLoad = false): boolean => {
    const rawHash = typeof location !== "undefined" ? location.hash : "";
    if (rawHash.startsWith("#s=")) {
      const code = rawHash.slice(3).trim();
      if (isInitialLoad && !hasLoadedSavedWorkspace()) {
        clearShareHashFromUrl();
        if (decodeAndApplyShareCode(code)) {
          pendingShareCode = "__APPLIED_SILENT__";
          return true;
        }
        pendingShareCode = "__INVALID__";
        return false;
      }
      if (isInitialLoad) {
        pendingShareCode = code;
        return false;
      }
      void handleIncomingShareCode(code, false);
      return false;
    }
    const hashView = rawHash.replace(/^#\/?/, "");
    if (["build", "enka", "timeline", "diag", "eval", "rank", "planner", "env", "wiki", "all"].includes(hashView)) {
      const next = hashView as StudioViewTab;
      const changed = appStore.state.studioView !== next || (next === "enka" && !appStore.state.enkaPanelOpen);
      appStore.state.studioView = next;
      if (next === "enka") appStore.state.enkaPanelOpen = true;
      return changed;
    }
    if (!isInitialLoad && !hashView && appStore.state.studioView !== "build") {
      appStore.state.studioView = "build";
      return true;
    }
    return false;
  };
  applyHashView(true);
  const onNavHashOrPop = () => {
    if (applyHashView(false)) refreshAllUI();
  };
  window.addEventListener("hashchange", onNavHashOrPop);
  window.addEventListener("popstate", onNavHashOrPop);

  const quickDropdown = document.getElementById("quickToolsDropdown") as HTMLDetailsElement | null;

  document.querySelectorAll<HTMLButtonElement>("#langSwitchBar .lang-btn, .dropdown-lang-row .lang-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = (btn.dataset.lang as LangCode) || "zh";
      if (quickDropdown) quickDropdown.open = false;
      if (appStore.state.lang === next) return;
      appStore.state.lang = next;
      refreshLangOnly();
    });
  });

  document.getElementById("toggleEnkaPanelBtn")?.addEventListener("click", () => {
    if (appStore.state.studioView === "enka") {
      appStore.state.enkaPanelOpen = false;
      switchStudioView("build");
    } else if (appStore.state.studioView === "all") {
      appStore.state.enkaPanelOpen = !appStore.state.enkaPanelOpen;
      refreshAllUI();
    } else {
      appStore.state.enkaPanelOpen = true;
      switchStudioView("enka");
    }
  });

  document.getElementById("togglePickerCollapseBtn")?.addEventListener("click", () => {
    appStore.state.pickerCollapsed = !appStore.state.pickerCollapsed;
    if (appStore.state.pickerCollapsed) finderPickOpen = false;
    refreshPickerVisibilityOnly();
    const rib = document.getElementById("quickPresetRibbon");
    if (rib) {
      renderQuickPresetRibbon();
      sectionRenderedSig.quickRibbon = computePickerSignature();
      if ((appStore.state.lang || "zh") !== "zh") localizeDOM(rib, appStore.state.lang || "zh");
    }
  });

  if (quickDropdown) {
    quickDropdown.querySelectorAll<HTMLButtonElement>(".dropdown-item").forEach((item) => {
      item.addEventListener("click", () => {
        quickDropdown.open = false;
      });
    });
    document.addEventListener("click", (e) => {
      if (quickDropdown.open && !quickDropdown.contains(e.target as Node)) {
        quickDropdown.open = false;
      }
    });
  }

  document.getElementById("undoActionBtn")?.addEventListener("click", () => {
    performGlobalUndo();
  });

  document.getElementById("showOnboardingBtn")?.addEventListener("click", () => {
    appStore.state.onboardingDismissed = false;
    switchStudioView("build");
  });

  document.getElementById("metricModeBtn")?.addEventListener("click", () => {
    appStore.state.env.metricMode = appStore.state.env.metricMode === "dpr" ? "dps" : "dpr";
    refreshAllUI();
  });

  document.getElementById("openWorkshopTopBtn")?.addEventListener("click", () => {
    openCustomWorkshop("chars", appStore.state.slots[0]?.cid || "1551");
  });

  document.getElementById("shareConfigTopBtn")?.addEventListener("click", () => {
    void copyCurrentShareUrl();
  });
  document.getElementById("footerShareBtn")?.addEventListener("click", () => {
    void copyCurrentShareUrl();
  });
  document.getElementById("openMetaVerBtn")?.addEventListener("click", () => openMetaModal("changelog"));
  document.getElementById("openMetaLogBtn")?.addEventListener("click", () => openMetaModal("changelog"));
  document.getElementById("workerPerfBadge")?.addEventListener("click", () => openMetaModal("changelog"));
  document.getElementById("footerChangelogBtn")?.addEventListener("click", () => openMetaModal("roadmap"));
  document.getElementById("forceReloadBtn")?.addEventListener("click", () => {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("_t", String(Date.now()));
      window.location.replace(u.toString());
    } catch {
      window.location.reload();
    }
  });

  document.getElementById("railOptWepChk")?.addEventListener("change", (e) => {
    appStore.state.optIncludeWeapon = (e.currentTarget as HTMLInputElement).checked;
    saveWorkspaceToStorage();
    syncGlobalOptControls();
  });

  document.getElementById("railOptFourStarChk")?.addEventListener("change", (e) => {
    appStore.state.optWeaponFourStarOnly = (e.currentTarget as HTMLInputElement).checked;
    saveWorkspaceToStorage();
    syncGlobalOptControls();
  });

  document.getElementById("autoDiscBtn")?.addEventListener("click", () => {
    void handleGlobalAutoDiscOptimize();
  });

  document.getElementById("setM0R1Btn")?.addEventListener("click", () => {
    pushUndoSnapshot("全队基准 0+1");
    appStore.state.slots.forEach((s) => {
      if (!s || !s.cid || !CHAR_MAP[s.cid]) return;
      const ch = CHAR_MAP[s.cid];
      s.m = ch.r === "A" ? 6 : 0;
      s.wid = SC_WEPS[ch.sig] ? ch.sig : s.wid;
      s.ref = SC_WEPS[s.wid]?.r === "S" ? 1 : 5;
      s.weightMode = "auto";
    });
    refreshAllUI();
    showUndoableToast("✓ 已切换全队至 0+1 基准（A级自动 6+5）", "ok");
  });

  document.getElementById("soloCarryBtn")?.addEventListener("click", () => {
    pushUndoSnapshot("1号位单人测试");
    appStore.state.slots[1] = null;
    appStore.state.slots[2] = null;
    if (appStore.state.timelineDirty) {
      appStore.state.timelineStale = true;
    } else {
      ensureTimelineInitialized(true);
    }
    refreshAllUI();
    showUndoableToast("✓ 已清空 2/3 号位进入 1 号位单人测试", "info");
  });

  document.getElementById("zeroSubDpsBtn")?.addEventListener("click", () => {
    pushUndoSnapshot("副C直伤归零");
    appStore.state.slots.forEach((s, idx) => {
      if (!s) return;
      s.weightMode = "manual";
      s.weight = idx === 0 ? 1.0 : 0.0;
    });
    refreshAllUI();
    showUndoableToast("✓ 已将 2/3 号位直伤权重设为 0%（纯测主C拐后直伤）", "info");
  });

  document.getElementById("setM6R5Btn")?.addEventListener("click", () => {
    pushUndoSnapshot("全队满配 6+5");
    appStore.state.slots.forEach((s) => {
      if (!s || !s.cid || !CHAR_MAP[s.cid]) return;
      const ch = CHAR_MAP[s.cid];
      s.m = 6;
      s.wid = SC_WEPS[ch.sig] ? ch.sig : s.wid;
      s.ref = 5;
      s.weightMode = "auto";
    });
    refreshAllUI();
    showUndoableToast("✓ 已切换全队至 6+5 满配", "ok");
  });

  document.getElementById("exportWorkspaceBtn")?.addEventListener("click", () => {
    const cleanState = deepClone(appStore.state);
    if (cleanState.env) {
      delete cleanState.env.timelineAnalysis;
      delete cleanState.env.timelineBlocks;
      delete cleanState.env.timelineAutoSig;
      delete cleanState.env.timelineAutoManaged;
    }
    const payload = {
      type: "zzz_v34_full_workspace_and_custom_db",
      exportedAt: new Date().toISOString(),
      workspace: cleanState,
      customDB,
      enkaVault
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "绝区零v3.4配队与合轴全量配置.json";
    a.click();
    URL.revokeObjectURL(a.href);
    showStudioToast("✓ 已导出全盘配置 JSON 文件", { tone: "ok" });
  });

  document.getElementById("importWorkspaceBtn")?.addEventListener("click", () => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".json,application/json";
    inp.onchange = (ev: any) => {
      const f = ev.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onerror = () => {
        showStudioToast("读取 JSON 文件失败，请重试", { tone: "error" });
      };
      reader.onload = async () => {
        let parsed: any;
        try {
          parsed = JSON.parse(String(reader.result));
        } catch {
          showStudioToast("导入失败：文件不是有效的 JSON 格式", { tone: "error" });
          return;
        }
        if (
          !parsed ||
          typeof parsed !== "object" ||
          (!parsed.workspace && !parsed.customDB && !parsed.enkaVault)
        ) {
          showStudioToast("导入失败：未检测到有效的配置结构 (workspace / customDB / enkaVault)", {
            tone: "error"
          });
          return;
        }

        const summaryParts: string[] = [];
        if (parsed.workspace && Array.isArray(parsed.workspace.slots)) {
          const teamNames = parsed.workspace.slots
            .filter((s: any) => s?.cid)
            .map((s: any) => CHAR_MAP[s.cid]?.n || s.cid)
            .join(" + ");
          summaryParts.push(`配队工作区：${teamNames || "空编队"}`);
        }
        if (parsed.customDB && typeof parsed.customDB === "object") {
          const cCount =
            Object.keys(parsed.customDB.chars || {}).length +
            Object.keys(parsed.customDB.weps || {}).length +
            Object.keys(parsed.customDB.discSets || {}).length +
            Object.keys(parsed.customDB.bangboos || {}).length +
            Object.keys(parsed.customDB.stageBuffs || {}).length +
            (Array.isArray(parsed.customDB.presetTeams) ? parsed.customDB.presetTeams.length : 0);
          summaryParts.push(`自定义工坊条目：${cCount} 项`);
        }
        if (parsed.enkaVault && typeof parsed.enkaVault === "object") {
          const aCount = Object.keys(parsed.enkaVault.agents || {}).length;
          const dCount = Array.isArray(parsed.enkaVault.discPool) ? parsed.enkaVault.discPool.length : 0;
          summaryParts.push(`Enka 练度柜：${aCount} 名角色 / ${dCount} 张驱动盘`);
        }

        const mode = await showStudioConfirm({
          title: "确认导入 JSON 配置？",
          message: "请选择将文件中的工坊/练度柜数据与本地「合并」还是「完全覆盖」（当前配队支持一键撤销）。",
          details: summaryParts.join(" ｜ "),
          confirmLabel: "合并导入（推荐）",
          secondaryLabel: "完全覆盖导入",
          cancelLabel: "取消"
        });
        if (mode === "cancel") return;

        pushUndoSnapshot("导入 JSON 配置");

        if (parsed.customDB && typeof parsed.customDB === "object") {
          if (mode === "confirm") {
            customDB.chars = { ...customDB.chars, ...(parsed.customDB.chars || {}) };
            customDB.weps = { ...customDB.weps, ...(parsed.customDB.weps || {}) };
            customDB.discSets = { ...customDB.discSets, ...(parsed.customDB.discSets || {}) };
            customDB.bangboos = { ...customDB.bangboos, ...(parsed.customDB.bangboos || {}) };
            customDB.stageBuffs = { ...customDB.stageBuffs, ...(parsed.customDB.stageBuffs || {}) };
            if (Array.isArray(parsed.customDB.deletedChars)) {
              customDB.deletedChars = [...new Set([...customDB.deletedChars, ...parsed.customDB.deletedChars])];
            }
            if (Array.isArray(parsed.customDB.presetTeams)) {
              const existingIds = new Set(customDB.presetTeams.map((p) => p.id));
              for (const p of parsed.customDB.presetTeams) {
                if (p && p.id && !existingIds.has(p.id)) {
                  customDB.presetTeams.push(deepClone(p));
                }
              }
            }
          } else {
            customDB.chars = deepClone(parsed.customDB.chars || {});
            customDB.deletedChars = Array.isArray(parsed.customDB.deletedChars)
              ? deepClone(parsed.customDB.deletedChars)
              : [];
            customDB.weps = deepClone(parsed.customDB.weps || {});
            customDB.discSets = deepClone(parsed.customDB.discSets || {});
            customDB.bangboos = deepClone(parsed.customDB.bangboos || {});
            customDB.stageBuffs = deepClone(parsed.customDB.stageBuffs || {});
            customDB.presetTeams = Array.isArray(parsed.customDB.presetTeams)
              ? deepClone(parsed.customDB.presetTeams)
              : [];
          }
          saveCustomDBToStorage();
          rebuildDataMaps();
        }

        if (parsed.enkaVault && typeof parsed.enkaVault === "object") {
          if (mode === "confirm") {
            if (parsed.enkaVault.lastUid) enkaVault.lastUid = String(parsed.enkaVault.lastUid);
            if (parsed.enkaVault.nickname) enkaVault.nickname = String(parsed.enkaVault.nickname);
            if (parsed.enkaVault.agents && typeof parsed.enkaVault.agents === "object") {
              enkaVault.agents = { ...enkaVault.agents, ...deepClone(parsed.enkaVault.agents) };
            }
            if (Array.isArray(parsed.enkaVault.discPool)) {
              mergeDiscsIntoPool(parsed.enkaVault.discPool);
            }
          } else {
            enkaVault.lastUid = String(parsed.enkaVault.lastUid || "");
            enkaVault.nickname = String(parsed.enkaVault.nickname || "");
            enkaVault.interKnotLv = Number(parsed.enkaVault.interKnotLv) || 60;
            enkaVault.signature = String(parsed.enkaVault.signature || "");
            enkaVault.region = String(parsed.enkaVault.region || "");
            enkaVault.ttlUntilMs = Number(parsed.enkaVault.ttlUntilMs) || 0;
            enkaVault.agents =
              parsed.enkaVault.agents && typeof parsed.enkaVault.agents === "object"
                ? deepClone(parsed.enkaVault.agents)
                : {};
            enkaVault.discPool = Array.isArray(parsed.enkaVault.discPool)
              ? deepClone(parsed.enkaVault.discPool)
              : [];
          }
          saveEnkaVaultToStorage();
        }

        if (parsed.workspace && typeof parsed.workspace === "object") {
          const curTheme = appStore.state.theme;
          const curLang = appStore.state.lang;
          appStore.state = normalizeWorkspaceState(parsed.workspace);
          if (!parsed.workspace.theme) appStore.state.theme = curTheme;
          if (!parsed.workspace.lang) appStore.state.lang = curLang;
        }

        refreshAllUI();
        showUndoableToast(
          mode === "confirm" ? "✓ 已合并导入全盘配置 JSON" : "✓ 已覆盖导入全盘配置 JSON",
          "ok"
        );
      };
      reader.readAsText(f);
    };
    inp.click();
  });

  document.getElementById("resetAllBtn")?.addEventListener("click", async () => {
    const choice = await showStudioConfirm({
      title: "重置全部默认参数？",
      message: "这将清空当前配队调整、环境设置与 A/B/C/D 方案快照，恢复到出厂默认配队（可通过撤销恢复）。",
      confirmLabel: "确认重置",
      cancelLabel: "取消",
      danger: true
    });
    if (choice !== "confirm") return;
    pushUndoSnapshot("重置全部默认参数");
    const curTheme = appStore.state.theme;
    const curLang = appStore.state.lang;
    const curOnboard = appStore.state.onboardingDismissed;
    appStore.state = makeInitialState();
    appStore.state.theme = curTheme;
    appStore.state.lang = curLang;
    appStore.state.onboardingDismissed = curOnboard;
    outputDrawerOpen = false;
    ensureTimelineInitialized(true);
    refreshAllUI();
    showUndoableToast("✓ 已重置全部默认参数", "info");
  });

  document.getElementById("themeToggleBtn")?.addEventListener("click", () => {
    appStore.state.theme = appStore.state.theme === "light" ? "dark" : "light";
    refreshThemeOnly();
  });

  document.getElementById("railBackdrop")?.addEventListener("click", () => {
    closeOutputDrawer();
  });
  document.getElementById("railCloseBtn")?.addEventListener("click", () => {
    if (outputDrawerOpen) {
      closeOutputDrawer();
      return;
    }
    if (appStore.state.outputRailPinned && isDesktopWideForPin()) {
      appStore.state.outputRailPinned = false;
      syncOutputRailUI();
      scheduleSaveWorkspace(150);
      restoreFocusSafe(document.getElementById("compactExpandBtn"));
    }
  });
  document.getElementById("railPinBtn")?.addEventListener("click", () => {
    toggleOutputPin();
  });
  document.getElementById("mobileDpsPill")?.addEventListener("click", () => {
    openOutputDrawer();
  });

  if (typeof window !== "undefined") {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (isStudioDialogOpen() || isAgentPickerOpen() || isEquipmentPickerOpen()) return;
        const wsModal = document.getElementById("workshopModal");
        if (wsModal && !wsModal.hidden) {
          e.preventDefault();
          void requestCloseCustomWorkshop();
          return;
        }
        const metaModal = document.getElementById("metaModal");
        if (metaModal && !metaModal.hidden) {
          e.preventDefault();
          closeMetaModal();
          return;
        }
        if (quickDropdown && quickDropdown.open) {
          e.preventDefault();
          quickDropdown.open = false;
          restoreFocusSafe(quickDropdown.querySelector<HTMLElement>("summary"));
          return;
        }
        if (outputDrawerOpen) {
          e.preventDefault();
          closeOutputDrawer();
          return;
        }
        if (document.getElementById("discOptResultBanner")) {
          e.preventDefault();
          closeDiscOptResultBanner();
        }
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "z"
      ) {
        const ae = document.activeElement as HTMLElement | null;
        const tag = ae?.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          ae?.isContentEditable
        ) {
          return;
        }
        if (isStudioDialogOpen() || isAgentPickerOpen() || isEquipmentPickerOpen()) return;
        const wsModal = document.getElementById("workshopModal");
        const metaModal = document.getElementById("metaModal");
        if ((wsModal && !wsModal.hidden) || (metaModal && !metaModal.hidden)) return;
        e.preventDefault();
        performGlobalUndo();
      }
    });

    if (typeof window.matchMedia === "function") {
      const mql = window.matchMedia("(min-width: 1280px)");
      const onMediaChange = () => syncOutputRailUI();
      if (typeof mql.addEventListener === "function") {
        mql.addEventListener("change", onMediaChange);
      } else if (typeof (mql as any).addListener === "function") {
        (mql as any).addListener(onMediaChange);
      }
    }

    const compactBarEl = document.getElementById("outputCompactBar");
    const appFrameEl = document.getElementById("appFrame");
    if (compactBarEl && appFrameEl && typeof IntersectionObserver !== "undefined") {
      const obs = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          appFrameEl.classList.toggle("mobile-bar-offscreen", !entry.isIntersecting);
        },
        { threshold: 0.05 }
      );
      obs.observe(compactBarEl);
    }

    if ((window as any).__AGY_ARTIFACT__ && document.documentElement) {
      appStore.state.theme = document.documentElement.classList.contains("light") ? "light" : "dark";
    }
    window.addEventListener("themechange", () => {
      if (document.documentElement) {
        appStore.state.theme = document.documentElement.classList.contains("light") ? "light" : "dark";
        refreshThemeOnly();
      }
    });
  }

  refreshAllUI();

  if (pendingShareCode === "__APPLIED_SILENT__") {
    showStudioToast("✓ 已从分享链接载入配队与环境配置", { tone: "ok" });
  } else if (pendingShareCode === "__INVALID__") {
    showStudioToast("分享链接无效或已损坏", { tone: "error" });
  } else if (pendingShareCode) {
    const codeToLoad = pendingShareCode;
    pendingShareCode = null;
    void handleIncomingShareCode(codeToLoad, true);
  }
}


