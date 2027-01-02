// ============================================================================
// ZZZ v3.4 Multi-Team Endgame Roster & Gear Assignment Planner Panel (F1)
// ============================================================================
// Lazy-loaded via dynamic `import()` when the user opens `#/planner`.
// Keeps initial `index.js` lean while delivering full 3-room / 4-room
// Deadly Assault & Shiyu Defense disjoint roster planning + Phase-3 disc borrows.
// ============================================================================

import { getElemAccentHex, renderAgentAvatar, renderBangbooAvatar } from "../data/enkaAssets";
import { BANGBOO_MAP, CHAR_MAP, SC_WEPS, STAGE_BUFFS, deepClone } from "../data/store";
import { escHtml } from "../engine/constants";
import {
  ENDGAME_BOSS_PRESETS,
  type EndgameBossPreset,
  applyEndgamePresetToEnv,
  resolveBossMechanicPhases
} from "../engine/endgameBenchmarks";
import type {
  MultiTeamDiscAllocationResult,
  MultiTeamObjective,
  MultiTeamSolution,
  MultiTeamSolveResult,
  RoomConstraint,
  RoomSquadCandidate
} from "../engine/multiTeamSolver";
import { getDefaultBangbooStar, simulateTeamV2 } from "../engine/simulator";
import { enkaVault } from "../enka/client";
import { type LangCode, localizeDOM } from "../i18n";
import {
  WorkerCancelledError,
  cancelWorkerChannel,
  runWorkerSolveEndgameRoster
} from "../worker/workerClient";
import { openAgentPickerModal } from "./agentPicker";
import {
  type StudioViewTab,
  appStore,
  ensureTimelineInitialized,
  fmtNum,
  fmtWan,
  pushUndoSnapshot,
  saveWorkspaceToStorage
} from "./appState";
import { getVaultSyncedSlotsMap } from "./enkaPanel";
import { runWithPreservedScroll, yieldToMain } from "./scrollGuard";
import { showStudioToast } from "./shareAndMeta";

export interface PlannerPanelCallbacks {
  onJumpView: (view: StudioViewTab) => void;
  onRefreshUI: () => void;
}

type ScenarioId = "da_cur_3" | "da_cur_4" | "shiyu_cur_3" | "da_next_3" | "shiyu_next_3" | "da_arc_341";

interface ScenarioSpec {
  id: ScenarioId;
  label: string;
  shortDesc: string;
  bossIds: string[];
}

const PLANNER_SCENARIOS: ScenarioSpec[] = [
  {
    id: "da_cur_3",
    label: "当期危局 3 试炼",
    shortDesc: "v3.4.2 S52 冥宁芙·刻琳 / 叶释渊 / 3.0基塔布鲁（9人不重 · 9★满星）",
    bossIds: ["da_v34_next_t1", "da_v34_next_t2", "da_v34_next_t3"]
  },
  {
    id: "da_cur_4",
    label: "当期危局 3+1 绝境",
    shortDesc: "3 试炼 + 绝境·3.0基塔布鲁（9人试炼+绝境可复用主力 · 绝境3万3★满奖）",
    bossIds: ["da_v34_next_t1", "da_v34_next_t2", "da_v34_next_t3", "da_v34_next_1"]
  },
  {
    id: "shiyu_cur_3",
    label: "当期式舆 3.4.2 三间",
    shortDesc: "12/25 第五防线 P64 5-1/5-2/5-3（9人不重+锁音擎驱动盘 · 冲10万S+）",
    bossIds: ["shiyu_v34_p2_r1", "shiyu_v34_p2_r2", "shiyu_v34_p2_r3"]
  },
  {
    id: "da_next_3",
    label: "01/01 危局 S53 预告",
    shortDesc: "v3.4.3 库萨里库 / 提丰·重装破坏者 / 特里薇亚（提前演练）",
    bossIds: ["da_v34_s53_t1", "da_v34_s53_t2", "da_v34_s53_t3"]
  },
  {
    id: "shiyu_next_3",
    label: "01/08 式舆 3.4.3 预告",
    shortDesc: "第五防线 P65 5-1/5-2/5-3（提前演练 · 锁音擎驱动盘）",
    bossIds: ["shiyu_v34_p3_r1", "shiyu_v34_p3_r2", "shiyu_v34_p3_r3"]
  },
  {
    id: "da_arc_341",
    label: "往期危局 3.4.1",
    shortDesc: "S51 新生之结 / 法厄同 / 特里薇亚（归档复盘）",
    bossIds: ["da_v34_cur_1", "da_v34_cur_2", "da_v34_cur_3"]
  }
];

const ELEM_ZH: Record<string, string> = {
  Physical: "物理",
  Fire: "火",
  Ice: "冰",
  Electric: "电",
  Ether: "以太",
  Wind: "风",
  Lumiflux: "辉光"
};

interface PlannerUIState {
  loading: boolean;
  progressPct: number;
  progressStage: string;
  errorMsg: string;
  result: MultiTeamSolveResult | null;
  selectedSolIdx: number;
  roomConstraints: Record<string, RoomConstraint>;
  discAllocLoading: boolean;
  discAllocResult: MultiTeamDiscAllocationResult | null;
  discAllocAbort: AbortController | null;
}

const PLANNER_STATE: PlannerUIState = {
  loading: false,
  progressPct: 0,
  progressStage: "",
  errorMsg: "",
  result: null,
  selectedSolIdx: 0,
  roomConstraints: {},
  discAllocLoading: false,
  discAllocResult: null,
  discAllocAbort: null
};

function getCurrentScenario(): ScenarioSpec {
  const id = (appStore.state.plannerScenario || "da_cur_3") as ScenarioId;
  return PLANNER_SCENARIOS.find((s) => s.id === id) || PLANNER_SCENARIOS[0];
}

function getBossById(id: string): EndgameBossPreset | undefined {
  return ENDGAME_BOSS_PRESETS.find((b) => b.id === id);
}

function getOrInitConstraint(bossId: string): RoomConstraint {
  if (!PLANNER_STATE.roomConstraints[bossId]) {
    PLANNER_STATE.roomConstraints[bossId] = { lockedCids: [], bannedCids: [] };
  }
  const c = PLANNER_STATE.roomConstraints[bossId];
  if (!c.lockedCids) c.lockedCids = [];
  if (!c.bannedCids) c.bannedCids = [];
  return c;
}

function applyRoomToWorkbench(room: RoomSquadCandidate, callbacks: PlannerPanelCallbacks): void {
  const bp = getBossById(room.bossId);
  const label = bp ? bp.name : room.bossId;
  pushUndoSnapshot(`载入多队排班：${label}`);
  appStore.state.slots = [0, 1, 2].map((i) => (room.slots[i] ? deepClone(room.slots[i]) : null));
  if (bp) {
    applyEndgamePresetToEnv(appStore.state.env, bp, room.stageId);
    appStore.state.env.stageBuffs = deepClone(STAGE_BUFFS[room.stageId] || STAGE_BUFFS.none);
  }
  if (room.bangbooId && BANGBOO_MAP[room.bangbooId]) {
    appStore.state.env.bangbooId = room.bangbooId;
    appStore.state.env.bangbooStar = room.bangbooStar || getDefaultBangbooStar(BANGBOO_MAP[room.bangbooId]);
  }
  appStore.state.timelineDirty = false;
  appStore.state.timelineStale = false;
  ensureTimelineInitialized(true);
  callbacks.onJumpView("build");
  showStudioToast(`✓ 已载入第 ${room.roomIdx + 1} 路「${room.names.join(" + ")}」并同步首领环境`, { tone: "ok" });
}

function saveRoomsToSnapshots(sol: MultiTeamSolution, callbacks: PlannerPanelCallbacks): void {
  pushUndoSnapshot("将多队排班存入快照 A/B/C");
  const count = Math.min(4, sol.rooms.length);
  const labels = ["A", "B", "C", "D"];
  for (let i = 0; i < count; i++) {
    const r = sol.rooms[i];
    const bp = getBossById(r.bossId);
    const snapEnv = deepClone(appStore.state.env);
    delete snapEnv.timelineAnalysis;
    delete snapEnv.timelineBlocks;
    delete snapEnv.timelineAutoSig;
    delete snapEnv.timelineAutoManaged;
    if (bp) {
      applyEndgamePresetToEnv(snapEnv, bp, r.stageId);
      snapEnv.stageBuffs = deepClone(STAGE_BUFFS[r.stageId] || STAGE_BUFFS.none);
    }
    snapEnv.bangbooId = r.bangbooId;
    snapEnv.bangbooStar = r.bangbooStar;
    const snapSlots = [0, 1, 2].map((k) => (r.slots[k] ? deepClone(r.slots[k]) : null));
    const simCheck = simulateTeamV2(snapSlots, snapEnv, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    appStore.state.snapshots[i] = {
      title: `R${i + 1} ${r.names.join("+")} (${fmtNum(r.roomScore)}分)`,
      teamDps: simCheck.teamDps,
      teamActualDps: simCheck.teamActualDps,
      teamDpr: simCheck.teamDpr,
      baseWeightedSum: simCheck.baseWeightedSum,
      cycleSec: simCheck.cycleSec,
      slots: snapSlots,
      env: snapEnv,
      timelineBlocks: [],
      timelineDirty: false,
      timelineStale: false
    };
  }
  saveWorkspaceToStorage();
  callbacks.onRefreshUI();
  showStudioToast(`✓ 已将 ${count} 路排班一键存入快照 ${labels.slice(0, count).join("/")}`, { tone: "ok" });
}

function renderRoomConstraintsHtml(scenario: ScenarioSpec): string {
  return `
    <div class="pl-constraints-grid">
      ${scenario.bossIds
        .map((bid, idx) => {
          const bp = getBossById(bid);
          if (!bp) return "";
          const c = getOrInitConstraint(bid);
          const lockedHtml = (c.lockedCids || [])
            .map((cid) => {
              const ch = CHAR_MAP[cid];
              if (!ch) return "";
              return `<span class="pl-chip lock">${renderAgentAvatar(ch.id, ch.n, ch.eb, "av-2xs")}<span>${escHtml(ch.n)}</span><button type="button" class="pl-chip-x" data-pl-rm-lock="${escHtml(bid)}:${escHtml(cid)}" aria-label="移除锁定">×</button></span>`;
            })
            .join("");
          const bannedHtml = (c.bannedCids || [])
            .map((cid) => {
              const ch = CHAR_MAP[cid];
              if (!ch) return "";
              return `<span class="pl-chip ban">${renderAgentAvatar(ch.id, ch.n, ch.eb, "av-2xs")}<span>${escHtml(ch.n)}</span><button type="button" class="pl-chip-x" data-pl-rm-ban="${escHtml(bid)}:${escHtml(cid)}" aria-label="移除禁用">×</button></span>`;
            })
            .join("");
          const weakTags = bp.weaknesses
            .map((w) => `<span class="eg-elem-tag weak">${escHtml(ELEM_ZH[w] || w)}弱</span>`)
            .join("");
          const resTags = bp.resistances
            .map((r) => `<span class="eg-elem-tag res">${escHtml(ELEM_ZH[r] || r)}抗</span>`)
            .join("");
          const clashTag =
            bp.controlSkillClash === "clashable"
              ? `<span class="badge b-ok" title="支持锋御/防护反制支援角力跳过控制技（约省 ${bp.clashTimeSavedSec || 7}s）">可角力</span>`
              : bp.controlSkillClash === "unclashable"
              ? `<span class="badge b-warn" title="首领拥有控制技但无法反制支援角力跳过">控制技不可角力</span>`
              : bp.mode === "da"
              ? `<span class="badge" title="该首领无控制技，锋御/防护无法触发角力">不可角力</span>`
              : "";
          const baseMech = resolveBossMechanicPhases(bp);
          const hasDodgeMech = Boolean(bp.mechanicPhases?.some((p) => p.kind === "dodge_sequence"));
          const parryTag = bp.requiresChainParry
            ? `<span class="badge b-warn" title="首领含「×连携双招架」，需至少 2 名招架支援角色才不亏时与操作分">需双招架</span>`
            : bp.requiresParry
            ? `<span class="badge b-info" title="首领含连续黄光招架破盾/击落机制，需至少 1 名招架支援角色">需招架</span>`
            : hasDodgeMech
            ? `<span class="badge b-info" title="首领含红光极限闪避反击破盾机制（全角色均可触发）">红光闪反</span>`
            : "";
          const mechSecTag =
            baseMech.totalSec > 0
              ? `<span class="badge mono" title="${escHtml(baseMech.summary || "")}">机制~${Math.round(baseMech.totalSec)}s</span>`
              : "";
          const ruleBadgeTag = bp.isAdversity
            ? `<span class="badge b-ok" title="绝境不锁试炼角色/音擎/驱动盘/邦布；24管血表 3★ 满奖线为 30,000 分">绝境独立不锁人 · 3★≥30,000</span>`
            : bp.mode === "shiyu"
            ? `<span class="badge b-info" title="式舆第五防线三间互斥锁定角色、音擎与驱动盘">锁音擎&amp;驱动盘</span>`
            : "";
          return `
            <div class="pl-room-setup-card">
              <div class="row" style="justify-content:space-between;gap:6px;">
                <strong>第 ${idx + 1} 路 · ${escHtml(bp.name.replace(/^.*?·\s*/, ""))}</strong>
                <div class="row" style="gap:4px;flex-wrap:wrap;">${ruleBadgeTag}${weakTags}${resTags}${parryTag}${clashTag}${mechSecTag}</div>
              </div>
              <div class="muted" style="font-size:11px;margin:2px 0 6px;">${escHtml(bp.roomMods?.mechanicSummary || bp.subtitle)}</div>
              <div class="pl-chip-row">
                <span class="muted" style="font-size:11px;">必上:</span>
                ${lockedHtml || `<span class="muted" style="font-size:11px;">自动</span>`}
                <button type="button" class="btn btn-xs" data-pl-add-lock="${escHtml(bid)}" ${(c.lockedCids?.length || 0) >= 3 ? "disabled" : ""}>+ 锁定</button>
              </div>
              <div class="pl-chip-row">
                <span class="muted" style="font-size:11px;">禁用:</span>
                ${bannedHtml || `<span class="muted" style="font-size:11px;">无</span>`}
                <button type="button" class="btn btn-xs" data-pl-add-ban="${escHtml(bid)}">+ 禁用</button>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderSolutionBodyHtml(
  res: MultiTeamSolveResult,
  selectedIdx: number
): string {
  if (res.solutions.length === 0) {
    return `
      <div class="lb-empty-box">
        <div class="lb-empty-title">当前约束下未找到完全不撞人的排班方案</div>
        <div class="lb-empty-sub">${escHtml(res.warnings.join("；") || "请尝试放宽「全亮额外能力」、切回「全角色池」或减少单路锁定/禁用限制。")}</div>
      </div>
    `;
  }

  const safeIdx = Math.max(0, Math.min(res.solutions.length - 1, selectedIdx));
  const sol = res.solutions[safeIdx];
  const displayRooms = PLANNER_STATE.discAllocResult?.updatedRooms || sol.rooms;
  const totalPoolDiscs = enkaVault.discPool.length;

  const solTabsHtml = res.solutions
    .map(
      (s, idx) => `
      <button type="button" class="lb-seg-btn ${idx === safeIdx ? "active" : ""}" data-pl-sol="${idx}">
        方案 #${idx + 1} · ${fmtNum(s.totalScore)}分 (${s.accountTotalGold}金)
      </button>
    `
    )
    .join("");

  const allocBannerHtml = PLANNER_STATE.discAllocResult
    ? `
      <div class="pl-alloc-card">
        <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div>
            <strong>二阶多队互斥借盘结果</strong>
            <span class="badge ${PLANNER_STATE.discAllocResult.totalScoreDelta >= 0 ? "b-ok" : "b-info"} mono" style="margin-left:6px;">
              总分 ${fmtNum(PLANNER_STATE.discAllocResult.beforeTotalScore)} → ${fmtNum(PLANNER_STATE.discAllocResult.afterTotalScore)} (${PLANNER_STATE.discAllocResult.totalScoreDelta >= 0 ? "+" : ""}${fmtNum(PLANNER_STATE.discAllocResult.totalScoreDelta)})
            </span>
          </div>
          <span class="muted mono" style="font-size:11px;">
            已分配 ${Object.keys(PLANNER_STATE.discAllocResult.assignedDiscUidsByCid).length} 人实盘 · 换盘 ${PLANNER_STATE.discAllocResult.borrowDiffs.length} 张 (${PLANNER_STATE.discAllocResult.elapsedMs} ms)
          </span>
        </div>
        ${
          PLANNER_STATE.discAllocResult.borrowDiffs.length > 0
            ? `<div class="pl-borrow-list">
                ${PLANNER_STATE.discAllocResult.borrowDiffs
                  .slice(0, 18)
                  .map(
                    (d) => `
                  <div class="pl-borrow-row mono">
                    <span class="badge">[${d.slot}] ${escHtml(d.set)} · ${escHtml(d.main)}</span>
                    <span>从 <strong>${escHtml(d.fromName)}</strong> 借给 <strong>${escHtml(d.toName)}</strong>（第 ${d.toRoomIdx + 1} 路）</span>
                  </div>
                `
                  )
                  .join("")}
              </div>`
            : `<div class="muted" style="font-size:12px;">全部驱动盘与原穿戴一致，无需跨角色借盘。</div>`
        }
      </div>
    `
    : "";

  return `
    <div class="pl-summary-bar">
      <div class="row" style="gap:8px;flex-wrap:wrap;">
        <div class="lb-seg-group" role="tablist" aria-label="备选排班方案">${solTabsHtml}</div>
        <span class="badge ${sol.allTargetsMet ? "b-ok" : "b-warn"}">${escHtml(sol.summaryTag)}</span>
        <span class="badge b-info mono">账号总计 ${sol.accountTotalGold} 限定金 · ${sol.accountLimitedSCount} 限S</span>
        ${
          sol.anniv31GlobalName
            ? `<span class="badge">3.1五选一全局免算：${escHtml(sol.anniv31GlobalName)}</span>`
            : ""
        }
        ${
          sol.bangbooConflicts > 0
            ? `<span class="badge b-warn">邦布池不足，${sol.bangbooConflicts} 路空置</span>`
            : res.bosses.some((b) => b.mode === "shiyu") && (sol.weaponConflicts || 0) === 0
            ? `<span class="badge b-ok">角色/邦布/S音擎 0 撞车</span>`
            : `<span class="badge b-ok">角色与邦布 0 撞车</span>`
        }
        ${
          (sol.weaponConflicts || 0) > 0
            ? `<span class="badge b-warn">音擎库存不足，${sol.weaponConflicts} 处冲突</span>`
            : ""
        }
      </div>
      <div class="row" style="gap:6px;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm btn-tonal" id="plSaveSnapsBtn" title="将本方案各路阵容直接存入右侧快照槽 A/B/C">一键存入快照 A/B/C</button>
        ${
          totalPoolDiscs >= 6
            ? `<button type="button" class="btn btn-sm btn-primary" id="plRunDiscAllocBtn" ${PLANNER_STATE.discAllocLoading ? "disabled" : ""}>
                ${PLANNER_STATE.discAllocLoading ? "借盘求解中..." : `二阶：互斥借盘 (${totalPoolDiscs}盘)`}
              </button>`
            : ""
        }
      </div>
    </div>

    ${allocBannerHtml}

    <div class="pl-rooms-grid">
      ${displayRooms
        .map((r, rIdx) => {
          const bp = getBossById(r.bossId);
          const stageShort = STAGE_BUFFS[r.stageId]?.name || r.stageName || "无";
          const membersHtml = r.slots
            .map((sl, sIdx) => {
              const ch = CHAR_MAP[sl.cid];
              if (!ch) return "";
              const w = SC_WEPS[sl.wid];
              const elemHex = getElemAccentHex(ch.eb, ch.id);
              const inv = w && w.r === "S" ? `${sl.m}+${sl.ref}` : `M${sl.m}`;
              return `
                <div class="pl-member-row" style="--elem:${elemHex}">
                  ${renderAgentAvatar(ch.id, ch.n, ch.eb, "av-sm")}
                  <div class="pl-member-copy">
                    <div class="row" style="gap:5px;flex-wrap:wrap;">
                      <strong>${escHtml(ch.n)}</strong>
                      <span class="badge mono" data-no-i18n>${sIdx === 0 ? "主C" : `0${sIdx + 1}`} · ${inv}</span>
                      ${sl.buildMode === "pieces" ? `<span class="badge b-ok">实盘</span>` : ""}
                    </div>
                    <div class="muted mono" style="font-size:11px;">
                      ${w ? escHtml(w.n) : "默认音擎"} · ${escHtml(sl.fourPc)}4+${escHtml(sl.twoPc)}2
                    </div>
                  </div>
                </div>
              `;
            })
            .join("");

          return `
            <div class="pl-room-result-card ${r.meetsTarget ? "is-pass" : "is-warn"}">
              <div class="pl-room-head">
                <div>
                  <div class="row" style="gap:6px;flex-wrap:wrap;">
                    <span class="badge b-info mono" data-no-i18n>ROOM 0${rIdx + 1}</span>
                    <strong>${escHtml(bp?.name || r.bossId)}</strong>
                    ${
                      r.estimate?.counterAssistTriggered
                        ? `<span class="badge b-ok" title="${escHtml(r.estimate.counterAssistNote || "")}">角力省${r.estimate.counterAssistTimeSavedSec}s</span>`
                        : ""
                    }
                    ${
                      (r.estimate?.mechanicDowntimeSec || 0) > 0
                        ? `<span class="badge ${(r.estimate?.mechanicPhaseBreakdown || []).some((p) => p.deltaSec > 0) ? "b-warn" : ""} mono" title="${escHtml(r.estimate.mechanicDowntimeSummary || "")}">机制耗${Math.round(r.estimate.mechanicDowntimeSec)}s</span>`
                        : ""
                    }
                  </div>
                  <div class="muted" style="font-size:11px;margin-top:2px;">推荐增益：${escHtml(stageShort.slice(0, 38))}</div>
                </div>
                <div class="pl-room-score-box mono">
                  <div class="pl-room-score-val">${fmtNum(r.roomScore)} 分</div>
                  <span class="badge b-${r.clearClass}">${escHtml(r.clearLabel)}</span>
                </div>
              </div>

              <div class="pl-members-list">${membersHtml}</div>

              <div class="pl-room-foot">
                <div class="muted mono row" style="font-size:11px;gap:5px;align-items:center;flex-wrap:wrap;">
                  ${(() => {
                    const bb = BANGBOO_MAP[r.bangbooId];
                    return `${renderBangbooAvatar(bb?.id || r.bangbooId, r.bangbooName, bb?.r || "S", bb?.elem || "Physical", "bb-xs")}<span>邦布：<strong>${escHtml(r.bangbooName)}</strong>${r.bangbooStar ? ` ${r.bangbooStar}★` : ""} · DPS ${fmtWan(r.teamActualDps)}/s · AA ${r.aaLitCount}/3 · ${r.goldBreakdown.totalGold}金</span>`;
                  })()}
                </div>
                <button type="button" class="btn btn-xs btn-primary" data-pl-apply-room="${rIdx}">载入主工作台 ↗</button>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

export function renderEndgamePlannerSection(callbacks: PlannerPanelCallbacks): void {
  const root = document.getElementById("secPlannerBody");
  if (!root) return;

  const scenario = getCurrentScenario();
  const objective = (appStore.state.plannerObjective || "max_total") as MultiTeamObjective;
  const useOwned = appStore.state.plannerUseOwned !== false;
  const useVault = appStore.state.plannerUseVault !== false;
  const reqAA = appStore.state.plannerReqAA !== false;
  const f2pWep = Boolean(appStore.state.plannerF2PWep);
  const ownedCount = (appStore.state.ownedChars || []).length;
  const vaultCount = Object.keys(enkaVault.agents || {}).length;

  runWithPreservedScroll(
    () => {
      root.innerHTML = `
        <div class="pl-shell">
          <div class="pl-deck card">
            <div class="pl-deck-row">
              <span class="lb-filter-lbl">终局场景</span>
              <div class="lb-seg-group" role="tablist" aria-label="多队排班场景">
                ${PLANNER_SCENARIOS.map(
                  (sc) => `
                  <button type="button" role="tab" aria-selected="${sc.id === scenario.id}" class="lb-seg-btn ${sc.id === scenario.id ? "active" : ""}" data-pl-scenario="${sc.id}" title="${escHtml(sc.shortDesc)}">
                    ${escHtml(sc.label)}
                  </button>
                `
                ).join("")}
              </div>
              <span class="muted" style="font-size:11.5px;">${escHtml(scenario.shortDesc)}</span>
            </div>

            <div class="pl-deck-row">
              <span class="lb-filter-lbl">排班目标</span>
              <div class="lb-seg-group" role="group" aria-label="优化目标">
                <button type="button" class="lb-seg-btn ${objective === "max_total" ? "active" : ""}" data-pl-obj="max_total" title="最大化全部房间总分">总分最大化</button>
                <button type="button" class="lb-seg-btn ${objective === "max_min" ? "active" : ""}" data-pl-obj="max_min" title="抬升最弱一路分数，均衡保底全满星">木桶保底满星</button>
                <button type="button" class="lb-seg-btn ${objective === "threshold_clear" ? "active" : ""}" data-pl-obj="threshold_clear" title="优先全路达标，再优化余量与限定金成本">达标省金稳过</button>
              </div>

              <div class="row" style="gap:6px;flex-wrap:wrap;margin-left:auto;">
                <label class="chk-pill"><input type="checkbox" id="plUseOwnedChk" ${useOwned ? "checked" : ""}> 仅用我的 Box (${ownedCount}人)</label>
                <label class="chk-pill"><input type="checkbox" id="plUseVaultChk" ${useVault ? "checked" : ""}> 套用展柜实盘 (${vaultCount}人)</label>
                <label class="chk-pill"><input type="checkbox" id="plReqAAChk" ${reqAA ? "checked" : ""}> 全员亮额外能力</label>
                <label class="chk-pill"><input type="checkbox" id="plF2PWepChk" ${f2pWep ? "checked" : ""}> A级满精替武</label>
              </div>
            </div>

            ${renderRoomConstraintsHtml(scenario)}

            <div class="row" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;">
              <div class="row" style="gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primary" id="plSolveBtn" ${PLANNER_STATE.loading ? "disabled" : ""}>
                  ${PLANNER_STATE.loading ? "正在全局排班求解..." : "开始多队全局排班求解"}
                </button>
                ${
                  PLANNER_STATE.loading
                    ? `<button type="button" class="btn btn-danger" id="plCancelBtn">取消求解</button>`
                    : ""
                }
                <button type="button" class="btn btn-ghost btn-sm" id="plClearConstraintsBtn">清空锁定/禁用</button>
              </div>
              <div class="muted mono" style="font-size:11.5px;">
                ${
                  PLANNER_STATE.result
                    ? `上次求解：${PLANNER_STATE.result.elapsedMs} ms · ${PLANNER_STATE.result.totalSimulated} 次模拟 · ${PLANNER_STATE.result.nodesExplored} 搜索节点`
                    : "角色全局互斥 · 邦布自动防撞车 · 3.1五选一全账号仅免算1次"
                }
              </div>
            </div>

            ${
              PLANNER_STATE.loading
                ? `
              <div class="pl-progress-wrap">
                <div class="pl-progress-bar"><div class="pl-progress-fill" style="width:${PLANNER_STATE.progressPct}%;"></div></div>
                <div class="muted mono" style="font-size:11.5px;margin-top:4px;">${PLANNER_STATE.progressPct}% · ${escHtml(PLANNER_STATE.progressStage || "正在初始化...")}</div>
              </div>
            `
                : ""
            }
            ${
              PLANNER_STATE.errorMsg
                ? `<div class="badge b-warn" style="margin-top:8px;">${escHtml(PLANNER_STATE.errorMsg)}</div>`
                : ""
            }
          </div>

          <div id="plResultHost">
            ${
              PLANNER_STATE.result
                ? renderSolutionBodyHtml(PLANNER_STATE.result, PLANNER_STATE.selectedSolIdx)
                : `<div class="lb-empty-box">
                    <div class="lb-empty-title">准备就绪 · 点击上方「开始多队全局排班求解」</div>
                    <div class="lb-empty-sub">系统将按所选终局各路首领弱点、房间机制与 3 选 1 场地增益，在你的 Box 内自动求解 3 路（或 3+1 绝境）完全不撞人、不撞邦布的 Top 3 最优配队方案。</div>
                  </div>`
            }
          </div>
        </div>
      `;

      bindPlannerEvents(root, scenario, callbacks);
      const lang: LangCode = appStore.state.lang || "zh";
      if (lang !== "zh") localizeDOM(root, lang);
    },
    { lockEls: [root] }
  );
}

function bindPlannerEvents(
  root: HTMLElement,
  scenario: ScenarioSpec,
  callbacks: PlannerPanelCallbacks
): void {
  root.querySelectorAll<HTMLButtonElement>("[data-pl-scenario]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = (btn.dataset.plScenario || "da_cur_3") as ScenarioId;
      if (next === appStore.state.plannerScenario) return;
      appStore.state.plannerScenario = next;
      PLANNER_STATE.result = null;
      PLANNER_STATE.discAllocResult = null;
      saveWorkspaceToStorage();
      renderEndgamePlannerSection(callbacks);
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-pl-obj]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appStore.state.plannerObjective = (btn.dataset.plObj || "max_total") as MultiTeamObjective;
      saveWorkspaceToStorage();
      renderEndgamePlannerSection(callbacks);
    });
  });

  root.querySelector<HTMLInputElement>("#plUseOwnedChk")?.addEventListener("change", (e) => {
    appStore.state.plannerUseOwned = (e.currentTarget as HTMLInputElement).checked;
    saveWorkspaceToStorage();
  });
  root.querySelector<HTMLInputElement>("#plUseVaultChk")?.addEventListener("change", (e) => {
    appStore.state.plannerUseVault = (e.currentTarget as HTMLInputElement).checked;
    saveWorkspaceToStorage();
  });
  root.querySelector<HTMLInputElement>("#plReqAAChk")?.addEventListener("change", (e) => {
    appStore.state.plannerReqAA = (e.currentTarget as HTMLInputElement).checked;
    saveWorkspaceToStorage();
  });
  root.querySelector<HTMLInputElement>("#plF2PWepChk")?.addEventListener("change", (e) => {
    appStore.state.plannerF2PWep = (e.currentTarget as HTMLInputElement).checked;
    saveWorkspaceToStorage();
  });

  root.querySelectorAll<HTMLButtonElement>("[data-pl-add-lock]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bid = btn.dataset.plAddLock || "";
      const bp = getBossById(bid);
      openAgentPickerModal({
        title: `锁定必上角色 · ${bp?.name || bid}`,
        subtitle: "选择该房间强制上阵的代理人（其余房间将自动避开此角色）",
        returnFocusEl: btn,
        onSelect: (cid) => {
          if (!cid) return;
          // Remove from other mutually-locked rooms' locks (allow reusing between Trials and Adversity)
          if (!bp?.isAdversity) {
            for (const [otherBid, rc] of Object.entries(PLANNER_STATE.roomConstraints)) {
              if (otherBid === bid || getBossById(otherBid)?.isAdversity) continue;
              if (rc.lockedCids) rc.lockedCids = rc.lockedCids.filter((x) => x !== cid);
            }
          }
          const c = getOrInitConstraint(bid);
          c.bannedCids = (c.bannedCids || []).filter((x) => x !== cid);
          if (!c.lockedCids!.includes(cid) && c.lockedCids!.length < 3) {
            c.lockedCids!.push(cid);
          }
          renderEndgamePlannerSection(callbacks);
        }
      });
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-pl-add-ban]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bid = btn.dataset.plAddBan || "";
      const bp = getBossById(bid);
      openAgentPickerModal({
        title: `禁用角色 · ${bp?.name || bid}`,
        subtitle: "选择该房间禁止使用的代理人",
        returnFocusEl: btn,
        onSelect: (cid) => {
          if (!cid) return;
          const c = getOrInitConstraint(bid);
          c.lockedCids = (c.lockedCids || []).filter((x) => x !== cid);
          if (!c.bannedCids!.includes(cid)) c.bannedCids!.push(cid);
          renderEndgamePlannerSection(callbacks);
        }
      });
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-pl-rm-lock]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [bid, cid] = (btn.dataset.plRmLock || "").split(":");
      const c = PLANNER_STATE.roomConstraints[bid];
      if (c?.lockedCids) c.lockedCids = c.lockedCids.filter((x) => x !== cid);
      renderEndgamePlannerSection(callbacks);
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-pl-rm-ban]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [bid, cid] = (btn.dataset.plRmBan || "").split(":");
      const c = PLANNER_STATE.roomConstraints[bid];
      if (c?.bannedCids) c.bannedCids = c.bannedCids.filter((x) => x !== cid);
      renderEndgamePlannerSection(callbacks);
    });
  });

  root.querySelector("#plClearConstraintsBtn")?.addEventListener("click", () => {
    PLANNER_STATE.roomConstraints = {};
    renderEndgamePlannerSection(callbacks);
  });

  root.querySelector("#plCancelBtn")?.addEventListener("click", () => {
    cancelWorkerChannel("endgame_roster");
    PLANNER_STATE.loading = false;
    PLANNER_STATE.progressStage = "已取消";
    renderEndgamePlannerSection(callbacks);
  });

  root.querySelector("#plSolveBtn")?.addEventListener("click", async () => {
    PLANNER_STATE.loading = true;
    PLANNER_STATE.progressPct = 5;
    PLANNER_STATE.progressStage = "正在准备多路环境与候选角色...";
    PLANNER_STATE.errorMsg = "";
    PLANNER_STATE.discAllocResult = null;
    renderEndgamePlannerSection(callbacks);

    const ownedCharIds = appStore.state.plannerUseOwned !== false ? appStore.state.ownedChars : null;
    const syncedSlotsByCid =
      appStore.state.plannerUseVault !== false ? getVaultSyncedSlotsMap() : undefined;

    try {
      const { result } = await runWorkerSolveEndgameRoster(
        {
          bossIds: scenario.bossIds,
          baseEnv: appStore.state.env,
          ownedCharIds,
          syncedSlotsByCid,
          roomConstraints: PLANNER_STATE.roomConstraints,
          objective: (appStore.state.plannerObjective || "max_total") as MultiTeamObjective,
          options: {
            requireAllAA: appStore.state.plannerReqAA !== false,
            useF2PWeps: Boolean(appStore.state.plannerF2PWep),
            topKPerRoom: 20,
            topSolutions: 3,
            enforceUniqueBangboo: true,
            enforceSingleAnniv31: true
          }
        },
        {
          latestWins: true,
          onProgress: (p) => {
            PLANNER_STATE.progressPct = Math.max(0, Math.min(100, Math.round((p.done / Math.max(1, p.total)) * 100)));
            PLANNER_STATE.progressStage = p.stage || "";
            const fill = document.querySelector<HTMLElement>(".pl-progress-fill");
            if (fill) fill.style.width = `${PLANNER_STATE.progressPct}%`;
          }
        }
      );
      PLANNER_STATE.result = result;
      PLANNER_STATE.selectedSolIdx = 0;
      PLANNER_STATE.loading = false;
      renderEndgamePlannerSection(callbacks);
      if (result.solutions.length > 0) {
        showStudioToast(
          `✓ 多队排班完成：最高总分 ${fmtNum(result.solutions[0].totalScore)}（${result.solutions[0].summaryTag}）`,
          { tone: "ok" }
        );
      }
    } catch (err: any) {
      PLANNER_STATE.loading = false;
      if (!(err instanceof WorkerCancelledError)) {
        PLANNER_STATE.errorMsg = err?.message || "排班求解失败";
      }
      renderEndgamePlannerSection(callbacks);
    }
  });

  // Solution switcher & room actions
  root.querySelectorAll<HTMLButtonElement>("[data-pl-sol]").forEach((btn) => {
    btn.addEventListener("click", () => {
      PLANNER_STATE.selectedSolIdx = Number(btn.dataset.plSol) || 0;
      PLANNER_STATE.discAllocResult = null;
      renderEndgamePlannerSection(callbacks);
    });
  });

  const activeSol = PLANNER_STATE.result?.solutions?.[PLANNER_STATE.selectedSolIdx];
  if (activeSol) {
    const rooms = PLANNER_STATE.discAllocResult?.updatedRooms || activeSol.rooms;
    root.querySelectorAll<HTMLButtonElement>("[data-pl-apply-room]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.plApplyRoom);
        const room = rooms[idx];
        if (room) applyRoomToWorkbench(room, callbacks);
      });
    });

    root.querySelector("#plSaveSnapsBtn")?.addEventListener("click", () => {
      saveRoomsToSnapshots(
        PLANNER_STATE.discAllocResult ? { ...activeSol, rooms: PLANNER_STATE.discAllocResult.updatedRooms } : activeSol,
        callbacks
      );
    });

    root.querySelector("#plRunDiscAllocBtn")?.addEventListener("click", async () => {
      if (PLANNER_STATE.discAllocAbort) PLANNER_STATE.discAllocAbort.abort();
      const ctrl = new AbortController();
      PLANNER_STATE.discAllocAbort = ctrl;
      PLANNER_STATE.discAllocLoading = true;
      renderEndgamePlannerSection(callbacks);
      try {
        const { solveMultiTeamDiscAllocation } = await import("../engine/multiTeamSolver");
        const bosses = scenario.bossIds
          .map((id) => getBossById(id))
          .filter((b): b is EndgameBossPreset => Boolean(b));
        const alloc = await solveMultiTeamDiscAllocation({
          solution: activeSol,
          bosses,
          baseEnv: appStore.state.env,
          discPool: enkaVault.discPool,
          shouldCancel: () => ctrl.signal.aborted,
          yieldFn: () => yieldToMain()
        });
        PLANNER_STATE.discAllocResult = alloc;
        showStudioToast(
          `✓ 互斥借盘完成：已为 ${Object.keys(alloc.assignedDiscUidsByCid).length} 人配齐实盘，需跨角色借盘 ${alloc.borrowDiffs.length} 张`,
          { tone: "ok" }
        );
      } catch (err: any) {
        PLANNER_STATE.errorMsg = err?.message || "互斥借盘计算失败";
      } finally {
        PLANNER_STATE.discAllocLoading = false;
        PLANNER_STATE.discAllocAbort = null;
        renderEndgamePlannerSection(callbacks);
      }
    });
  }
}
