// ============================================================================
// ZZZ v3.4 Gold-Cost & Limited-S DPS Leaderboard Panel (Gensri-Style)
// ============================================================================
// Single unified leaderboard with stepless dual-handle 0~36 Gold Range slider,
// Limited-S filter option (All / With Limited S / Without Limited S), Per-Carry
// vs All-Teams toggle, live current-squad rank pinning, and 1-click apply.
// ============================================================================

import { BANGBOO_MAP, CHAR_MAP, SC_WEPS, STAGE_BUFFS, customDB, deepClone } from "../data/store";
import { getElemAccentHex, renderAgentAvatar, renderBangbooAvatar } from "../data/enkaAssets";
import { ALL_ELEMENTS, escHtml } from "../engine/constants";
import {
  LEADERBOARD_GOLD_MAX,
  LEADERBOARD_GOLD_MIN,
  type GoldBucketId,
  type LeaderboardComputeResult,
  type LeaderboardEntry,
  type LeaderboardFilter,
  type LeaderboardSortBy,
  type LeaderboardViewMode,
  type LimitedSFilterMode,
  type RankedLeaderboardRow,
  bucketToGoldRange,
  computeDpsLeaderboard,
  filterAndRankLeaderboard,
  getEntrySortMetric,
  matchesGoldRange,
  normalizeGoldRange
} from "../engine/dpsLeaderboard";
import { resolveMatchedEndgamePreset } from "../engine/endgameBenchmarks";
import { analyzeTeamGoldCost, formatTeamGoldTooltip } from "../engine/goldCost";
import { getDefaultBangbooStar } from "../engine/simulator";
import { SWAP_PRESETS } from "../engine/swapTimeline";
import { type LangCode, localizeDOM } from "../i18n";
import { runWorkerComputeDpsLeaderboard } from "../worker/workerClient";
import {
  type StudioViewTab,
  appStore,
  ensureTimelineInitialized,
  fmtNum,
  fmtWan,
  pushUndoSnapshot
} from "./appState";
import { showStudioToast } from "./shareAndMeta";

const ELEM_ZH: Record<string, string> = {
  Physical: "物理",
  Fire: "火",
  Ice: "冰",
  Electric: "电",
  Ether: "以太",
  Wind: "风",
  Lumiflux: "辉光"
};

const CARRY_ROLES: Array<{ id: string; label: string }> = [
  { id: "ALL", label: "全特性" },
  { id: "Attack", label: "强攻" },
  { id: "Anomaly", label: "异常" },
  { id: "Rupture", label: "命破" },
  { id: "Armorer", label: "锋御" }
];

const GOLD_SCALE_MARKS = [0, 6, 12, 18, 24, 30, 36] as const;

function isFullGoldRange(minGold: number, maxGold: number): boolean {
  return minGold <= LEADERBOARD_GOLD_MIN && maxGold >= LEADERBOARD_GOLD_MAX;
}

function formatGoldRangeLabel(minGold: number, maxGold: number): string {
  const { min, max } = normalizeGoldRange(minGold, maxGold);
  if (isFullGoldRange(min, max)) return "全金数";
  if (min === max) return `${min}金`;
  return `${min} ~ ${max}金`;
}

let lbSeq = 0;
let lbLoading = false;
let lbCacheKey = "";
let lbCacheResult: LeaderboardComputeResult | null = null;
let lbErrorMsg = "";
let lbExpandedCarryIds = new Set<string>();
let lbSearchComposing = false;

export interface LeaderboardPanelCallbacks {
  onApplySquad: (entry: LeaderboardEntry) => void;
  onJumpView: (view: StudioViewTab) => void;
  onRefreshUI: () => void;
}

function getFilterFromState(): LeaderboardFilter {
  const st = appStore.state;
  const range =
    typeof st.rankGoldMin === "number" || typeof st.rankGoldMax === "number"
      ? normalizeGoldRange(st.rankGoldMin, st.rankGoldMax)
      : bucketToGoldRange(
          (st.rankGoldBucket || "all") as GoldBucketId,
          st.rankGoldMode === "max" ? "max" : "exact"
        );
  return {
    goldMin: range.min,
    goldMax: range.max,
    limitedS: st.rankLimitedS === "with" || st.rankLimitedS === "without" ? st.rankLimitedS : "all",
    viewMode: st.rankViewMode === "allTeams" ? "allTeams" : "perCarry",
    roleFilter: st.rankRoleFilter || "ALL",
    elemFilter: st.rankElemFilter || "ALL",
    search: st.rankSearch || "",
    sortBy:
      st.rankSortBy === "dpr" || st.rankSortBy === "efficiency"
        ? st.rankSortBy
        : "dps"
  };
}

function computeEnvCacheKey(): string {
  const env = appStore.state.env || {};
  const customVer =
    Object.keys(customDB.chars).length +
    ":" +
    Object.keys(customDB.weps).length +
    ":" +
    Object.keys(customDB.discSets).length;
  return JSON.stringify({
    def: env.enemyDef,
    res: env.elemResMap,
    stage: env.stageId,
    sb: env.stageId === "custom" ? env.stageBuffs : null,
    sm: env.stunMultBase,
    dt: env.dazeThreshold,
    sd: env.stunDurationBase,
    as: env.anomThresholdScale,
    ds: env.disorderSec,
    mf: env.miasmaFactor,
    rb: env.rollBudget,
    spm: env.stunPhysicsMode,
    ha: env.highAggro,
    pa: env.potAwakening,
    er2: env.er2pcCountsInit,
    sp: env.swapConfig?.preset || env.swapMode,
    eg: env.activeEndgameId || "",
    rm: env.bossRoomMods || null,
    cv: customVer
  });
}

function buildMetricDisplay(entry: LeaderboardEntry, sortBy: LeaderboardSortBy): { primary: string; unit: string } {
  if (sortBy === "dpr") {
    return { primary: fmtWan(entry.teamDpr), unit: "/ 轮" };
  }
  if (sortBy === "efficiency") {
    if (entry.totalGold === 0) {
      return { primary: fmtNum(entry.teamActualDps), unit: "0金免费" };
    }
    return { primary: fmtNum(entry.goldEfficiency), unit: "/ 金·秒" };
  }
  return { primary: fmtNum(entry.teamActualDps), unit: "/ 秒" };
}

function renderMemberChipsHtml(entry: LeaderboardEntry): string {
  return entry.slotBriefs
    .map((b, idx) => {
      const elemHex = getElemAccentHex(b.eb);
      const cls = b.exemptTag
        ? "lb-mchip exempt"
        : b.rank === "A"
          ? "lb-mchip arank"
          : "lb-mchip lim";
      const exemptBadge = b.exemptTag ? `<span class="lb-mexempt">${escHtml(b.exemptTag)}</span>` : "";
      const roleLead = idx === 0 ? "lb-mchip-carry" : "";
      const tip = `${b.name} (${b.investLabel}) · 音擎: ${b.wepName} R${b.ref} · ${b.fourPc}4+${b.twoPc}2 · 本槽 ${b.slotGold}金${b.exemptTag ? ` (${b.exemptTag})` : ""}`;
      return `<span class="${cls} ${roleLead}" style="--elem:${elemHex}" title="${escHtml(tip)}">
        <span class="lb-mname">${escHtml(b.name)}</span>
        <span class="lb-minv mono" data-no-i18n>${escHtml(b.investLabel)}</span>
        ${exemptBadge}
      </span>`;
    })
    .join("");
}

function renderEntryAvatarsHtml(entry: LeaderboardEntry, sizeClass: "av-sm" | "av-xs" = "av-sm"): string {
  return entry.slotBriefs
    .map((b, idx) => {
      const carryCls = idx === 0 ? " lb-av-carry" : "";
      return `<span class="lb-av-wrap${carryCls}">${renderAgentAvatar(b.cid, b.name, b.eb, sizeClass)}</span>`;
    })
    .join("");
}

function renderGoldAndLimBadgesHtml(entry: LeaderboardEntry): string {
  const tip = formatTeamGoldTooltip(entry.goldBreakdown);
  const goldCls = entry.totalGold === 0 ? "lb-gold-pill zero" : entry.totalGold <= 3 ? "lb-gold-pill low" : entry.totalGold <= 6 ? "lb-gold-pill mid" : "lb-gold-pill high";
  const limPill = entry.hasLimitedS
    ? `<span class="lb-lim-pill has" title="${escHtml(tip)}">${entry.limitedSAgentCount}限S</span>`
    : `<span class="lb-lim-pill free" title="${escHtml(tip)}">零限S</span>`;
  return `
    <span class="${goldCls} mono" title="${escHtml(tip)}">${entry.totalGold}金</span>
    ${limPill}
  `;
}

function renderCurrentSquadPinHtml(
  sim: any,
  entries: LeaderboardEntry[],
  rankedRows: RankedLeaderboardRow[],
  filter: LeaderboardFilter
): string {
  const slots = appStore.state.slots || [];
  const validSlots = slots.filter((s) => s?.cid && CHAR_MAP[s.cid]);
  if (validSlots.length === 0 || !sim || !sim.teamActualDps) {
    return "";
  }
  const bd = analyzeTeamGoldCost(slots, CHAR_MAP, SC_WEPS);
  const tip = formatTeamGoldTooltip(bd);
  const curDps = Number(sim.teamActualDps) || 0;
  const curDpr = Number(sim.teamDpr) || 0;
  const curEff = bd.totalGold > 0 ? curDps / bd.totalGold : curDps;
  const curMetric =
    filter.sortBy === "dpr" ? curDpr : filter.sortBy === "efficiency" ? curEff : curDps;

  const carrySlot = validSlots[0]!;
  const carryCh = CHAR_MAP[carrySlot.cid];
  const matchesLim =
    filter.limitedS === "all" ||
    (filter.limitedS === "with" && bd.hasLimitedS) ||
    (filter.limitedS === "without" && !bd.hasLimitedS);
  const filterMin = filter.goldMin ?? LEADERBOARD_GOLD_MIN;
  const filterMax = filter.goldMax ?? LEADERBOARD_GOLD_MAX;
  const matchesGold = matchesGoldRange(bd.totalGold, filterMin, filterMax);
  const matchesRole = !filter.roleFilter || filter.roleFilter === "ALL" || carryCh?.wt === filter.roleFilter;
  const matchesElem = !filter.elemFilter || filter.elemFilter === "ALL" || carryCh?.eb === filter.elemFilter;
  const inCurrentFilter = matchesLim && matchesGold && matchesRole && matchesElem;

  let rankText = "";
  let pctText = "";
  if (rankedRows.length > 0) {
    const topVal = Math.max(1, getEntrySortMetric(rankedRows[0].entry, filter.sortBy));
    const pct = (curMetric / topVal) * 100;
    pctText = `达榜首 ${pct.toFixed(1)}%`;
    if (inCurrentFilter) {
      let betterCnt = 0;
      for (const r of rankedRows) {
        if (getEntrySortMetric(r.entry, filter.sortBy) > curMetric) betterCnt++;
      }
      rankText = `当前榜定位：<strong>#${betterCnt + 1}</strong> / ${rankedRows.length}`;
    } else {
      const reasons: string[] = [];
      if (!matchesGold) {
        reasons.push(`金数(${bd.totalGold}金)不在「${formatGoldRangeLabel(filterMin, filterMax)}」`);
      }
      if (!matchesLim) {
        reasons.push(bd.hasLimitedS ? "含限定S" : "不含限定S");
      }
      if (!matchesRole) reasons.push(`主C特性(${carryCh?.p || ""})`);
      if (!matchesElem) reasons.push(`主C属性(${ELEM_ZH[carryCh?.eb || ""] || ""})`);

      // Compute rank against unfiltered global pool
      const allRanked = filterAndRankLeaderboard(entries, {
        ...filter,
        goldMin: LEADERBOARD_GOLD_MIN,
        goldMax: LEADERBOARD_GOLD_MAX,
        limitedS: "all",
        roleFilter: "ALL",
        elemFilter: "ALL",
        search: ""
      });
      let globalBetter = 0;
      for (const r of allRanked) {
        if (getEntrySortMetric(r.entry, filter.sortBy) > curMetric) globalBetter++;
      }
      rankText = `未命中当前筛选(${reasons.join("·")}) · 全榜约 <strong>#${globalBetter + 1}</strong> / ${allRanked.length}`;
    }
  }

  const avHtml = validSlots
    .map((s) => {
      const ch = CHAR_MAP[s!.cid];
      return renderAgentAvatar(ch.id, ch.n, ch.eb, "av-xs");
    })
    .join("");
  const squadSummary = bd.slots
    .map((s) => {
      const inv = s.wepRank === "S" ? `${s.m}+${s.ref}` : `M${s.m}`;
      return `${s.agentName} ${inv}`;
    })
    .join(" · ");

  const heroVal =
    filter.sortBy === "dpr"
      ? `${fmtWan(curDpr)} / 轮`
      : filter.sortBy === "efficiency"
        ? bd.totalGold > 0
          ? `${fmtNum(curEff)} / 金·秒`
          : `${fmtNum(curDps)} (0金)`
        : `${fmtNum(curDps)} / 秒`;

  return `
    <div class="lb-current-pin ${inCurrentFilter ? "in-scope" : "out-scope"}" title="${escHtml(tip)}">
      <div class="lb-pin-left">
        <span class="lb-pin-tag">当前工作台配队</span>
        <div class="lb-pin-avs" data-no-i18n>${avHtml}</div>
        <div class="lb-pin-info">
          <div class="lb-pin-members">${escHtml(squadSummary)}</div>
          <div class="lb-pin-meta">
            <span class="lb-gold-pill ${bd.totalGold === 0 ? "zero" : "mid"} mono">${bd.totalGold}金</span>
            <span class="lb-lim-pill ${bd.hasLimitedS ? "has" : "free"}">${bd.hasLimitedS ? `${bd.limitedSAgentCount}限S` : "零限S"}</span>
            ${bd.exemptNotes.length > 0 ? `<span class="lb-pin-exempt">${escHtml(bd.exemptNotes.join(" · "))}</span>` : ""}
          </div>
        </div>
      </div>
      <div class="lb-pin-right">
        <div class="lb-pin-dps mono" data-no-i18n>${heroVal}</div>
        <div class="lb-pin-rank">${rankText}${pctText ? ` <span class="lb-pin-pct mono">(${pctText})</span>` : ""}</div>
      </div>
    </div>
  `;
}

function renderRankedListHtml(
  rankedRows: RankedLeaderboardRow[],
  filter: LeaderboardFilter,
  loading: boolean
): string {
  if (loading) {
    return `
      <div class="lb-loading-box">
        <div class="lb-spinner" aria-hidden="true"></div>
        <div>
          <div class="lb-loading-title">Worker 后台正在推演全金数配队 DPS 基准…</div>
          <div class="lb-loading-sub">按当前敌人/首领、场地增益、词条数与合轴模型同步计算 ~400 套全分段配置（完成后拖动金数范围与限定S筛选 0ms 瞬切）</div>
        </div>
      </div>
    `;
  }
  if (lbErrorMsg) {
    return `<div class="lb-empty-box">排行推演异常：${escHtml(lbErrorMsg)}</div>`;
  }
  if (rankedRows.length === 0) {
    const curMin = filter.goldMin ?? LEADERBOARD_GOLD_MIN;
    const curMax = filter.goldMax ?? LEADERBOARD_GOLD_MAX;
    const hint =
      filter.limitedS === "without" && curMin > 2
        ? "提示：「不含限定S（零限平民）」队伍最高仅需 0~2 金（全免费/常驻/3.1自选角色 + 少量限定音擎），可将金数下限拉回 0~2 金或点击「全金数」，或切回「全部队伍」查看高金配队。"
        : `当前金数范围「${formatGoldRangeLabel(curMin, curMax)}」下暂无匹配配队，可适当拉宽滑条区间、放宽限定S/特性筛选或清空搜索关键词。`;
    return `
      <div class="lb-empty-box">
        <div class="lb-empty-title">当前筛选条件下暂无匹配配队</div>
        <div class="lb-empty-sub">${escHtml(hint)}</div>
        <button type="button" class="btn btn-tonal btn-sm" id="lbResetFiltersBtn">重置筛选条件</button>
      </div>
    `;
  }

  return `
    <div class="lb-list" role="list">
      ${rankedRows
        .map((row) => {
          const e = row.entry;
          const elemHex = getElemAccentHex(e.carryEb);
          const metric = buildMetricDisplay(e, filter.sortBy);
          const barWidth = Math.max(4, Math.min(100, row.pctOfTop));
          const rankCls = row.rank === 1 ? "top1" : row.rank === 2 ? "top2" : row.rank === 3 ? "top3" : "";
          const tierCls = `tier-${row.tier.replace(".", "_")}`;
          const isExpanded = filter.viewMode === "perCarry" && lbExpandedCarryIds.has(e.carryCid);
          const hasAlts = filter.viewMode === "perCarry" && row.altEntries.length > 0;
          const aaOk = e.aaLitCount >= e.activeCount;
          const effHint = e.totalGold > 0 ? `单金 ${fmtNum(e.goldEfficiency)}/s` : "0金零抽卡成本";
          const secTelemetry =
            filter.sortBy === "dpr"
              ? `DPS ${fmtNum(e.teamActualDps)}/s · ${e.cycleSec.toFixed(1)}s · ${effHint}`
              : `DPR ${fmtWan(e.teamDpr)} · ${e.cycleSec.toFixed(1)}s · ${effHint}`;

          const altsHtml =
            hasAlts && isExpanded
              ? `
                <div class="lb-alts-drawer">
                  <div class="lb-alts-head">${escHtml(e.carryName)} 在当前条件下的其他配队 / 金数配置（按排名降序）：</div>
                  ${row.altEntries
                    .map((alt) => {
                      const altMetric = buildMetricDisplay(alt, filter.sortBy);
                      const altPct =
                        getEntrySortMetric(e, filter.sortBy) > 0
                          ? (getEntrySortMetric(alt, filter.sortBy) / getEntrySortMetric(e, filter.sortBy)) * 100
                          : 0;
                      return `
                        <div class="lb-alt-row">
                          <div class="lb-alt-avs" data-no-i18n>${renderEntryAvatarsHtml(alt, "av-xs")}</div>
                          <div class="lb-alt-info">
                            <div class="lb-alt-chips">${renderMemberChipsHtml(alt)}</div>
                            <div class="lb-alt-sub">${escHtml(alt.teamName)} · ${escHtml(alt.profileTag)} · 邦布: ${escHtml(alt.bangbooName)}</div>
                          </div>
                          <div class="lb-alt-badges">${renderGoldAndLimBadgesHtml(alt)}</div>
                          <div class="lb-alt-val">
                            <span class="mono" data-no-i18n>${altMetric.primary}</span>
                            <span class="lb-alt-pct mono">较主C最强 ${(altPct - 100).toFixed(1)}%</span>
                          </div>
                          <button type="button" class="btn btn-tonal btn-xs lb-apply-btn" data-lb-apply="${escHtml(alt.id)}">套用</button>
                        </div>
                      `;
                    })
                    .join("")}
                </div>
              `
              : "";

          return `
            <div class="lb-row-card ${rankCls}" role="listitem" style="--carry-elem:${elemHex}">
              <div class="lb-row-main">
                <div class="lb-col-rank">
                  <span class="lb-rank-num ${rankCls} mono" data-no-i18n>#${row.rank}</span>
                  <span class="lb-tier-badge ${tierCls}" data-no-i18n>${row.tier}</span>
                </div>

                <div class="lb-col-squad">
                  <div class="lb-squad-top">
                    <div class="lb-avs" data-no-i18n>${renderEntryAvatarsHtml(e, "av-sm")}</div>
                    <div class="lb-squad-copy">
                      <div class="lb-squad-title-line">
                        <span class="lb-team-name">${escHtml(e.teamName)}</span>
                        <span class="lb-profile-tag">${escHtml(e.profileTag)}</span>
                        <span class="lb-role-pill">${escHtml(e.carryWtZh)}·${escHtml(ELEM_ZH[e.carryEb] || e.carryEb)}</span>
                      </div>
                      <div class="lb-member-chips">${renderMemberChipsHtml(e)}</div>
                    </div>
                  </div>
                </div>

                <div class="lb-col-cost">
                  <div class="lb-cost-badges">${renderGoldAndLimBadgesHtml(e)}</div>
                  <div class="lb-cost-sub" title="邦布与额外能力激活状态">
                    ${(() => {
                      const bb = BANGBOO_MAP[e.bangbooId];
                      return `${renderBangbooAvatar(bb?.id || e.bangbooId, e.bangbooName, bb?.r || "S", bb?.elem || "Physical", "bb-xs")}<span>${escHtml(e.bangbooName)}</span>`;
                    })()}
                    <span class="lb-aa-chip ${aaOk ? "ok" : "warn"}" data-no-i18n>AA ${e.aaLitCount}/${e.activeCount}</span>
                  </div>
                </div>

                <div class="lb-col-bar">
                  <div class="lb-bar-head">
                    <span class="lb-metric-val">
                      <strong class="mono" data-no-i18n>${metric.primary}</strong>
                      <small>${metric.unit}</small>
                    </span>
                    <span class="lb-pct-val mono" data-no-i18n>${row.pctOfTop.toFixed(1)}%</span>
                  </div>
                  <div class="lb-bar-track" aria-hidden="true">
                    <div class="lb-bar-fill" style="width:${barWidth.toFixed(2)}%;background:${elemHex}"></div>
                  </div>
                  <div class="lb-bar-sub mono">${escHtml(secTelemetry)}</div>
                </div>

                <div class="lb-col-actions">
                  <button type="button" class="btn btn-primary btn-xs lb-apply-btn" data-lb-apply="${escHtml(e.id)}" title="一键将此配队、影画、音擎与驱动盘载入工作台">套用</button>
                  ${
                    hasAlts
                      ? `<button type="button" class="btn btn-tonal btn-xs lb-alts-btn ${isExpanded ? "active" : ""}" data-lb-toggle-carry="${escHtml(e.carryCid)}">${isExpanded ? "收起 ▲" : `+${row.altEntries.length} 变阵 ▾`}</button>`
                      : ""
                  }
                </div>
              </div>
              ${altsHtml}
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function syncDualGoldSliderVisuals(
  root: HTMLElement,
  rawMin: number,
  rawMax: number
): void {
  const minPos = Math.max(LEADERBOARD_GOLD_MIN, Math.min(LEADERBOARD_GOLD_MAX, rawMin));
  const maxPos = Math.max(minPos, Math.min(LEADERBOARD_GOLD_MAX, rawMax));
  const rMin = Math.round(minPos);
  const rMax = Math.round(maxPos);
  const isFull = isFullGoldRange(rMin, rMax);

  const rangeBox = root.querySelector<HTMLElement>("#lbGoldRangeBox");
  if (rangeBox) {
    rangeBox.style.setProperty("--attr-min", String(LEADERBOARD_GOLD_MIN));
    rangeBox.style.setProperty("--attr-max", String(LEADERBOARD_GOLD_MAX));
    rangeBox.style.setProperty("--min-value", minPos.toFixed(3));
    rangeBox.style.setProperty("--max-value", maxPos.toFixed(3));
    rangeBox.classList.toggle("is-point", rMin === rMax);
    rangeBox.classList.toggle("is-full", isFull);
  }

  const fillEl = root.querySelector<HTMLElement>("#lbGoldRangeFill");
  if (fillEl) {
    fillEl.classList.toggle("is-pannable", maxPos - minPos >= 1 && !isFull);
  }

  const bubbleMin = root.querySelector<HTMLElement>("#lbGoldBubbleMin");
  const bubbleMax = root.querySelector<HTMLElement>("#lbGoldBubbleMax");
  if (bubbleMin && bubbleMax) {
    if (maxPos - minPos < 3.8) {
      const midPos = (minPos + maxPos) / 2;
      bubbleMin.style.setProperty("--bubble-pos", midPos.toFixed(3));
      bubbleMin.textContent = rMin === rMax ? `${rMin}金` : `${rMin}~${rMax}金`;
      bubbleMax.classList.add("is-merged");
    } else {
      bubbleMin.style.setProperty("--bubble-pos", minPos.toFixed(3));
      bubbleMin.textContent = `${rMin}金`;
      bubbleMax.style.setProperty("--bubble-pos", maxPos.toFixed(3));
      bubbleMax.textContent = `${rMax}金`;
      bubbleMax.classList.remove("is-merged");
    }
  }

  const minSlider = root.querySelector<HTMLInputElement>("#lbGoldMinSlider");
  const maxSlider = root.querySelector<HTMLInputElement>("#lbGoldMaxSlider");
  if (minSlider) {
    minSlider.setAttribute("aria-valuetext", `${rMin}金`);
  }
  if (maxSlider) {
    maxSlider.setAttribute("aria-valuetext", `${rMax}金`);
  }
  if (minSlider && maxSlider) {
    if (minPos >= LEADERBOARD_GOLD_MAX - 0.5) {
      minSlider.style.zIndex = "4";
      maxSlider.style.zIndex = "3";
    } else if (maxPos <= LEADERBOARD_GOLD_MIN + 0.5) {
      minSlider.style.zIndex = "3";
      maxSlider.style.zIndex = "4";
    }
  }
}

function renderDynamicPartsInPlace(
  root: HTMLElement,
  sim: any,
  callbacks: LeaderboardPanelCallbacks,
  opts?: { preserveVisualThumbs?: boolean }
): void {
  const filter = getFilterFromState();
  const entries = lbCacheResult?.entries || [];
  const rankedRows = filterAndRankLeaderboard(entries, filter);
  const filterMin = filter.goldMin ?? LEADERBOARD_GOLD_MIN;
  const filterMax = filter.goldMax ?? LEADERBOARD_GOLD_MAX;
  const isFull = isFullGoldRange(filterMin, filterMax);
  const activeCnt = rankedRows.length;
  const readoutLabelText = formatGoldRangeLabel(filterMin, filterMax);

  // 1) Update dual-handle gold range slider, readout badge, and reset button
  if (!opts?.preserveVisualThumbs) {
    const minSlider = root.querySelector<HTMLInputElement>("#lbGoldMinSlider");
    const maxSlider = root.querySelector<HTMLInputElement>("#lbGoldMaxSlider");
    if (minSlider && Number(minSlider.value) !== filterMin) {
      minSlider.value = String(filterMin);
    }
    if (maxSlider && Number(maxSlider.value) !== filterMax) {
      maxSlider.value = String(filterMax);
    }
    syncDualGoldSliderVisuals(root, filterMin, filterMax);
  }

  const readoutEl = root.querySelector<HTMLElement>("#lbGoldReadout");
  if (readoutEl) {
    readoutEl.classList.toggle("is-zero", !lbLoading && activeCnt === 0);
    readoutEl.classList.toggle("is-all", isFull);
  }
  const readoutLabelEl = root.querySelector<HTMLElement>("#lbGoldReadoutLabel");
  if (readoutLabelEl) {
    readoutLabelEl.textContent = readoutLabelText;
  }
  const readoutCntEl = root.querySelector<HTMLElement>("#lbGoldReadoutCnt");
  if (readoutCntEl) {
    readoutCntEl.textContent = lbLoading ? "…" : String(activeCnt);
  }
  const resetGoldBtn = root.querySelector<HTMLButtonElement>("#lbGoldResetBtn");
  if (resetGoldBtn) {
    resetGoldBtn.disabled = isFull;
  }

  // 2) Update segmented toggles active state
  root.querySelectorAll<HTMLButtonElement>("[data-lb-lims]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lbLims === filter.limitedS);
  });
  root.querySelectorAll<HTMLButtonElement>("[data-lb-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lbView === filter.viewMode);
  });
  root.querySelectorAll<HTMLButtonElement>("[data-lb-sort]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lbSort === filter.sortBy);
  });
  root.querySelectorAll<HTMLButtonElement>("[data-lb-role]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lbRole === filter.roleFilter);
  });
  root.querySelectorAll<HTMLButtonElement>("[data-lb-elem]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lbElem === filter.elemFilter);
  });

  // 3) Update summary & status badge
  const statusEl = root.querySelector<HTMLElement>("#lbStatusBadge");
  if (statusEl) {
    statusEl.textContent = lbLoading
      ? "Worker 后台推演中..."
      : lbCacheResult
        ? `共 ${lbCacheResult.totalSimulated} 套基准 · 命中 ${rankedRows.length} 项 (${lbCacheResult.elapsedMs} ms)`
        : "准备就绪";
  }

  // 4) Update pinned current squad bar
  const pinSlot = root.querySelector<HTMLElement>("#lbCurrentPinSlot");
  if (pinSlot) {
    pinSlot.innerHTML = lbLoading ? "" : renderCurrentSquadPinHtml(sim, entries, rankedRows, filter);
  }

  // 5) Update ranked list body
  const listSlot = root.querySelector<HTMLElement>("#lbResultsSlot");
  if (listSlot) {
    listSlot.innerHTML = renderRankedListHtml(rankedRows, filter, lbLoading);
    bindResultsInteractions(listSlot, root, sim, callbacks, entries);
  }

  const lang: LangCode = appStore.state.lang || "zh";
  if (lang !== "zh") {
    localizeDOM(root, lang);
  }
}

function bindResultsInteractions(
  listSlot: HTMLElement,
  root: HTMLElement,
  sim: any,
  callbacks: LeaderboardPanelCallbacks,
  entries: LeaderboardEntry[]
): void {
  const entryMap = new Map<string, LeaderboardEntry>();
  for (const e of entries) entryMap.set(e.id, e);

  listSlot.querySelectorAll<HTMLButtonElement>("[data-lb-apply]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.lbApply || "";
      const target = entryMap.get(id);
      if (!target) return;
      callbacks.onApplySquad(target);
    });
  });

  listSlot.querySelectorAll<HTMLButtonElement>("[data-lb-toggle-carry]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cid = btn.dataset.lbToggleCarry || "";
      if (!cid) return;
      if (lbExpandedCarryIds.has(cid)) lbExpandedCarryIds.delete(cid);
      else lbExpandedCarryIds.add(cid);
      renderDynamicPartsInPlace(root, sim, callbacks);
    });
  });

  listSlot.querySelector<HTMLButtonElement>("#lbResetFiltersBtn")?.addEventListener("click", () => {
    appStore.state.rankGoldMin = LEADERBOARD_GOLD_MIN;
    appStore.state.rankGoldMax = LEADERBOARD_GOLD_MAX;
    appStore.state.rankGoldBucket = "all";
    appStore.state.rankGoldMode = "exact";
    appStore.state.rankLimitedS = "all";
    appStore.state.rankRoleFilter = "ALL";
    appStore.state.rankElemFilter = "ALL";
    appStore.state.rankSearch = "";
    const searchInput = root.querySelector<HTMLInputElement>("#lbSearchInput");
    if (searchInput) searchInput.value = "";
    renderDynamicPartsInPlace(root, sim, callbacks);
  });
}

function triggerLeaderboardCompute(
  root: HTMLElement,
  sim: any,
  callbacks: LeaderboardPanelCallbacks,
  forceRecompute = false
): void {
  const envKey = computeEnvCacheKey();
  if (!forceRecompute && lbCacheResult && lbCacheKey === envKey && !lbLoading) {
    return;
  }
  const mySeq = ++lbSeq;
  lbCacheKey = envKey;
  lbLoading = true;
  lbErrorMsg = "";
  renderDynamicPartsInPlace(root, sim, callbacks);

  runWorkerComputeDpsLeaderboard(appStore.state.env)
    .then(({ result }) => {
      if (mySeq !== lbSeq) return;
      lbCacheResult = result;
      lbLoading = false;
      const curRoot = document.getElementById("secRankBody");
      if (curRoot) renderDynamicPartsInPlace(curRoot, appStore.lastSimResult || sim, callbacks);
    })
    .catch((err: any) => {
      if (mySeq !== lbSeq || err?.cancelled) return;
      try {
        lbCacheResult = computeDpsLeaderboard(appStore.state.env, CHAR_MAP, SC_WEPS, BANGBOO_MAP);
        lbLoading = false;
        showStudioToast(`强度排行已切换主线程推演 (${err?.message || "fallback"})`, { tone: "warn", durationMs: 2400 });
      } catch (e2: any) {
        lbLoading = false;
        lbErrorMsg = e2?.message || String(e2);
      }
      const curRoot = document.getElementById("secRankBody");
      if (curRoot) renderDynamicPartsInPlace(curRoot, appStore.lastSimResult || sim, callbacks);
    });
}

export function applyLeaderboardEntryToWorkbench(entry: LeaderboardEntry): void {
  const { state } = appStore;
  pushUndoSnapshot(`套用排行配队：${entry.teamName} (${entry.totalGold}金)`);
  state.slots = [0, 1, 2].map((i) => (entry.slots[i] ? deepClone(entry.slots[i]) : null));
  if (entry.bangbooId && BANGBOO_MAP[entry.bangbooId]) {
    state.env.bangbooId = entry.bangbooId;
    state.env.bangbooStar = getDefaultBangbooStar(BANGBOO_MAP[entry.bangbooId]);
  }
  state.timelineDirty = false;
  state.timelineStale = false;
  ensureTimelineInitialized(true);
}

/**
 * Renders the unified Gold-Cost & Limited-S DPS Leaderboard into #secRankBody.
 */
export function renderDpsLeaderboardSection(
  sim: any,
  callbacks: LeaderboardPanelCallbacks
): void {
  const root = document.getElementById("secRankBody");
  if (!root) return;

  const filter = getFilterFromState();
  const env = appStore.state.env || {};
  const matchedBoss = resolveMatchedEndgamePreset(env);
  const stageName = STAGE_BUFFS[env.stageId || "none"]?.name || "无额外场地增益";
  const swapTag = SWAP_PRESETS[env.swapConfig?.preset || env.swapMode || "standard"]?.tag || "标准合轴";
  const envDesc = matchedBoss
    ? matchedBoss.mode === "dummy"
      ? `标准木桩 (无弱点 · DEF ${env.enemyDef}) · ${stageName} · ${env.rollBudget || 28}词条 · ${swapTag}`
      : `首领：${matchedBoss.name} (DEF ${env.enemyDef}) · ${stageName} · ${env.rollBudget || 28}词条 · ${swapTag}`
    : `自定义环境 (DEF ${env.enemyDef || 953}) · ${stageName} · ${env.rollBudget || 28}词条 · ${swapTag}`;

  // If the filter shell is already mounted and user is typing in search, preserve focus and only update dynamic parts
  const existingSearch = root.querySelector<HTMLInputElement>("#lbSearchInput");
  const envBannerEl = root.querySelector<HTMLElement>("#lbEnvDescText");
  if (existingSearch && envBannerEl) {
    envBannerEl.textContent = envDesc;
    const envKey = computeEnvCacheKey();
    if (lbCacheKey !== envKey) {
      triggerLeaderboardCompute(root, sim, callbacks, false);
    } else {
      renderDynamicPartsInPlace(root, sim, callbacks);
    }
    return;
  }

  const initMin = filter.goldMin ?? LEADERBOARD_GOLD_MIN;
  const initMax = filter.goldMax ?? LEADERBOARD_GOLD_MAX;
  const initIsFull = isFullGoldRange(initMin, initMax);
  const initReadoutLabel = formatGoldRangeLabel(initMin, initMax);

  root.innerHTML = `
    <div class="lb-shell">
      <div class="lb-top-strip">
        <div class="lb-env-strip">
          <span class="lb-env-dot" aria-hidden="true"></span>
          <span class="lb-env-txt" id="lbEnvDescText">${escHtml(envDesc)}</span>
          <button type="button" class="btn btn-tonal btn-xs" id="lbJumpEnvBtn">切换首领/环境 ↗</button>
        </div>
        <div class="lb-top-right">
          <span class="lb-status-badge mono" id="lbStatusBadge">准备就绪</span>
          <button type="button" class="btn btn-tonal btn-xs" id="lbRecomputeBtn" title="按当前环境重新推演全部基准配队">重算</button>
        </div>
      </div>

      <div class="lb-rule-note">
        <span class="lb-rule-badge">计金与免算口径</span>
        <span>
          A级、常驻S（含常驻S音擎）、<strong>佩洛伊斯(满配)</strong>、<strong>知更鸟(0影)</strong>、<strong>悠真(0影)</strong>、<strong>照(0影)</strong> 均 <strong>0金且不算限定S</strong>；
          <strong>3.1二周年五选一</strong>（简 / 零号·安比 / 扳机 / 卢西娅 / 雨果）每队自动免算最优的 <strong>1只 0+1</strong>（抽取影画 M1+ 或同队第2只照常计金与限定S）。
        </span>
      </div>

      <div class="lb-filter-deck">
        <div class="lb-filter-row lb-filter-gold-row" role="group" aria-labelledby="lbGoldRangeLbl">
          <span class="lb-filter-lbl" id="lbGoldRangeLbl">金数范围</span>
          <div class="lb-gold-slider-wrap">
            <div class="lb-gold-readout ${initIsFull ? "is-all" : ""}" id="lbGoldReadout" aria-live="polite">
              <span class="lb-gold-readout-val" id="lbGoldReadoutLabel">${escHtml(initReadoutLabel)}</span>
              <span class="lb-gold-readout-cnt mono" id="lbGoldReadoutCnt" data-no-i18n>…</span>
            </div>
            <div
              class="lb-dual-range-box ${initIsFull ? "is-full" : ""}"
              id="lbGoldRangeBox"
              style="--attr-min:${LEADERBOARD_GOLD_MIN};--attr-max:${LEADERBOARD_GOLD_MAX};--min-value:${initMin};--max-value:${initMax}"
            >
              <div class="lb-dual-range-stage" id="lbGoldRangeStage">
                <div class="lb-dual-range-rail" id="lbGoldRangeRail" aria-hidden="true"></div>
                <div class="lb-dual-range-fill" id="lbGoldRangeFill" title="按住黄色区间可左右平移整个金数窗口" aria-hidden="true"></div>
                <span class="lb-dual-bubble lb-dual-bubble-min mono" id="lbGoldBubbleMin" style="--bubble-pos:${initMin}" aria-hidden="true" data-no-i18n>${initMin}金</span>
                <span class="lb-dual-bubble lb-dual-bubble-max mono" id="lbGoldBubbleMax" style="--bubble-pos:${initMax}" aria-hidden="true" data-no-i18n>${initMax}金</span>
                <input
                  type="range"
                  id="lbGoldMinSlider"
                  name="lbGoldMin"
                  class="lb-dual-range-input lb-dual-range-min"
                  min="${LEADERBOARD_GOLD_MIN}"
                  max="${LEADERBOARD_GOLD_MAX}"
                  step="0.01"
                  value="${initMin}"
                  aria-label="最低限定金数"
                  aria-valuetext="${initMin}金"
                />
                <input
                  type="range"
                  id="lbGoldMaxSlider"
                  name="lbGoldMax"
                  class="lb-dual-range-input lb-dual-range-max"
                  min="${LEADERBOARD_GOLD_MIN}"
                  max="${LEADERBOARD_GOLD_MAX}"
                  step="0.01"
                  value="${initMax}"
                  aria-label="最高限定金数"
                  aria-valuetext="${initMax}金"
                />
              </div>
              <div class="lb-dual-scale" aria-hidden="true">
                ${GOLD_SCALE_MARKS.map((g) => {
                  const ratio = g / LEADERBOARD_GOLD_MAX;
                  const lbl = g === 0 ? "0金" : g === LEADERBOARD_GOLD_MAX ? `${g}金` : String(g);
                  return `<span class="lb-dual-scale-mark" style="--mark-ratio:${ratio.toFixed(6)}" data-no-i18n><span class="lb-dual-scale-pip"></span><span class="lb-dual-scale-lbl mono">${lbl}</span></span>`;
                }).join("")}
              </div>
            </div>
            <button type="button" class="btn btn-tonal btn-xs lb-gold-reset-btn" id="lbGoldResetBtn" ${initIsFull ? "disabled" : ""} title="重置为全金数 (0 ~ 36金)">全金数</button>
          </div>
        </div>

        <div class="lb-filter-row lb-filter-core-row">
          <div class="lb-ctrl-cluster">
            <span class="lb-filter-lbl">是否限定S</span>
            <div class="lb-seg-group lb-lims-group" role="group" aria-label="是否限定S筛选选项">
              <button type="button" class="lb-seg-btn ${filter.limitedS === "all" ? "active" : ""}" data-lb-lims="all">全部队伍</button>
              <button type="button" class="lb-seg-btn ${filter.limitedS === "with" ? "active" : ""}" data-lb-lims="with">仅含限定S</button>
              <button type="button" class="lb-seg-btn lb-seg-free ${filter.limitedS === "without" ? "active" : ""}" data-lb-lims="without" title="仅显示不含计费限定S代理人的队伍（允许A级、常驻S、佩洛伊斯满配、知更鸟/悠真/照0影、以及每队1只3.1二周年五选一0+1）">不含限定S (零限平民)</button>
            </div>
          </div>

          <div class="lb-ctrl-cluster">
            <span class="lb-filter-lbl">展示视角</span>
            <div class="lb-seg-group" role="group" aria-label="排行榜视角">
              <button type="button" class="lb-seg-btn ${filter.viewMode === "perCarry" ? "active" : ""}" data-lb-view="perCarry" title="每个主C只取当前条件下最强的一套配队上榜，可点击变阵展开">每主C最强队</button>
              <button type="button" class="lb-seg-btn ${filter.viewMode === "allTeams" ? "active" : ""}" data-lb-view="allTeams" title="展开全部符合条件的配队与金数方案同台排名">全部配队展开</button>
            </div>
          </div>

          <div class="lb-ctrl-cluster">
            <span class="lb-filter-lbl">排序指标</span>
            <div class="lb-seg-group" role="group" aria-label="排序指标">
              <button type="button" class="lb-seg-btn ${filter.sortBy === "dps" ? "active" : ""}" data-lb-sort="dps">按 DPS</button>
              <button type="button" class="lb-seg-btn ${filter.sortBy === "dpr" ? "active" : ""}" data-lb-sort="dpr">按单轮 DPR</button>
              <button type="button" class="lb-seg-btn ${filter.sortBy === "efficiency" ? "active" : ""}" data-lb-sort="efficiency" title="按每金 DPS 产出效率排序（0金队伍按无抽卡成本直排）">单金效率</button>
            </div>
          </div>
        </div>

        <div class="lb-filter-row lb-filter-sub-row">
          <div class="lb-pill-group" role="group" aria-label="主C特性筛选">
            ${CARRY_ROLES.map(
              (r) =>
                `<button type="button" class="lb-mini-pill ${filter.roleFilter === r.id ? "active" : ""}" data-lb-role="${r.id}">${escHtml(r.label)}</button>`
            ).join("")}
          </div>
          <div class="lb-pill-group" role="group" aria-label="主C属性筛选">
            <button type="button" class="lb-mini-pill ${filter.elemFilter === "ALL" ? "active" : ""}" data-lb-elem="ALL">全属性</button>
            ${ALL_ELEMENTS.map(
              (el) =>
                `<button type="button" class="lb-mini-pill ${filter.elemFilter === el.eb ? "active" : ""}" data-lb-elem="${el.eb}" style="--pill-elem:${getElemAccentHex(el.eb)}">${escHtml(el.zh)}</button>`
            ).join("")}
          </div>
          <div class="lb-search-box">
            <input type="search" id="lbSearchInput" class="lb-search-input" placeholder="搜角色 / 配队 / 音擎（如 挽昼 知更鸟 卢西娅）" value="${escHtml(filter.search)}" autocomplete="off" />
          </div>
        </div>
      </div>

      <div id="lbCurrentPinSlot"></div>
      <div id="lbResultsSlot"></div>
    </div>
  `;

  // Bind controls once
  root.querySelector("#lbJumpEnvBtn")?.addEventListener("click", () => callbacks.onJumpView("env"));
  root.querySelector("#lbRecomputeBtn")?.addEventListener("click", () => {
    triggerLeaderboardCompute(root, sim, callbacks, true);
  });

  const minSlider = root.querySelector<HTMLInputElement>("#lbGoldMinSlider");
  const maxSlider = root.querySelector<HTMLInputElement>("#lbGoldMaxSlider");
  const rangeStage = root.querySelector<HTMLElement>("#lbGoldRangeStage");
  const rangeFill = root.querySelector<HTMLElement>("#lbGoldRangeFill");
  const resetGoldBtn = root.querySelector<HTMLButtonElement>("#lbGoldResetBtn");

  const commitGoldRangeIfChanged = (rawMin: number, rawMax: number, preserveVisualThumbs: boolean) => {
    const nextMin = Math.max(LEADERBOARD_GOLD_MIN, Math.min(LEADERBOARD_GOLD_MAX, Math.round(rawMin)));
    const nextMax = Math.max(nextMin, Math.min(LEADERBOARD_GOLD_MAX, Math.round(rawMax)));
    syncDualGoldSliderVisuals(root, rawMin, rawMax);
    if (appStore.state.rankGoldMin === nextMin && appStore.state.rankGoldMax === nextMax) {
      return;
    }
    appStore.state.rankGoldMin = nextMin;
    appStore.state.rankGoldMax = nextMax;
    renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks, { preserveVisualThumbs });
  };

  const settleSliderThumbsToIntegers = () => {
    if (!minSlider || !maxSlider) return;
    const settledMin = Math.max(LEADERBOARD_GOLD_MIN, Math.min(LEADERBOARD_GOLD_MAX, Math.round(Number(minSlider.value))));
    const settledMax = Math.max(settledMin, Math.min(LEADERBOARD_GOLD_MAX, Math.round(Number(maxSlider.value))));
    minSlider.value = String(settledMin);
    maxSlider.value = String(settledMax);
    syncDualGoldSliderVisuals(root, settledMin, settledMax);
    if (appStore.state.rankGoldMin !== settledMin || appStore.state.rankGoldMax !== settledMax) {
      appStore.state.rankGoldMin = settledMin;
      appStore.state.rankGoldMax = settledMax;
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    }
  };

  const clientXToGold = (clientX: number): number => {
    if (!rangeStage) return 0;
    const rect = rangeStage.getBoundingClientRect();
    const rawThumb = getComputedStyle(rangeStage).getPropertyValue("--slider-thumb-size").trim();
    const rootFs = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const thumbPx = rawThumb.endsWith("rem")
      ? (parseFloat(rawThumb) || 1.25) * rootFs
      : parseFloat(rawThumb) || 20;
    const travel = Math.max(1, rect.width - thumbPx);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left - thumbPx / 2) / travel));
    return LEADERBOARD_GOLD_MIN + ratio * (LEADERBOARD_GOLD_MAX - LEADERBOARD_GOLD_MIN);
  };

  if (minSlider && maxSlider && rangeStage) {
    minSlider.addEventListener("input", () => {
      const maxPos = Number(maxSlider.value);
      let nextPos = Number(minSlider.value);
      if (nextPos > maxPos) {
        nextPos = maxPos;
        minSlider.value = String(nextPos);
      }
      commitGoldRangeIfChanged(nextPos, maxPos, true);
    });

    maxSlider.addEventListener("input", () => {
      const minPos = Number(minSlider.value);
      let nextPos = Number(maxSlider.value);
      if (nextPos < minPos) {
        nextPos = minPos;
        maxSlider.value = String(nextPos);
      }
      commitGoldRangeIfChanged(minPos, nextPos, true);
    });

    minSlider.addEventListener("change", settleSliderThumbsToIntegers);
    maxSlider.addEventListener("change", settleSliderThumbsToIntegers);

    const bindThumbPointer = (inputEl: HTMLInputElement) => {
      inputEl.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        const startMin = Number(minSlider.value);
        const startMax = Number(maxSlider.value);
        // When both thumbs overlap at the same gold point, allow seamless bidirectional dragging
        if (Math.abs(startMax - startMin) < 0.05) {
          ev.preventDefault();
          const anchor = Math.round(startMin);
          rangeStage.classList.add("is-dragging");
          try {
            rangeStage.setPointerCapture(ev.pointerId);
          } catch {
            // Synthetic mouse events may not have an active pointerId
          }
          let lastVal = anchor;
          const onOverlapMove = (moveEv: PointerEvent) => {
            const val = clientXToGold(moveEv.clientX);
            lastVal = val;
            if (val <= anchor) {
              minSlider.value = String(val);
              maxSlider.value = String(anchor);
              commitGoldRangeIfChanged(val, anchor, true);
            } else {
              minSlider.value = String(anchor);
              maxSlider.value = String(val);
              commitGoldRangeIfChanged(anchor, val, true);
            }
          };
          const onOverlapEnd = () => {
            rangeStage.classList.remove("is-dragging");
            window.removeEventListener("pointermove", onOverlapMove);
            window.removeEventListener("pointerup", onOverlapEnd);
            window.removeEventListener("pointercancel", onOverlapEnd);
            settleSliderThumbsToIntegers();
            (lastVal < anchor ? minSlider : maxSlider).focus();
          };
          window.addEventListener("pointermove", onOverlapMove);
          window.addEventListener("pointerup", onOverlapEnd);
          window.addEventListener("pointercancel", onOverlapEnd);
          return;
        }
        rangeStage.classList.add("is-dragging");
      });
      inputEl.addEventListener("pointerup", () => rangeStage.classList.remove("is-dragging"));
      inputEl.addEventListener("pointercancel", () => rangeStage.classList.remove("is-dragging"));
      inputEl.addEventListener("blur", () => rangeStage.classList.remove("is-dragging"));
    };
    bindThumbPointer(minSlider);
    bindThumbPointer(maxSlider);

    const handleThumbKeydown = (which: "min" | "max", ev: KeyboardEvent) => {
      const stepDelta =
        ev.key === "ArrowRight" || ev.key === "ArrowUp"
          ? 1
          : ev.key === "ArrowLeft" || ev.key === "ArrowDown"
            ? -1
            : ev.key === "PageUp"
              ? 3
              : ev.key === "PageDown"
                ? -3
                : ev.key === "Home"
                  ? -999
                  : ev.key === "End"
                    ? 999
                    : 0;
      if (!stepDelta) return;
      ev.preventDefault();
      const curMin = Math.round(Number(minSlider.value));
      const curMax = Math.round(Number(maxSlider.value));
      if (which === "min") {
        const nextMin = Math.max(LEADERBOARD_GOLD_MIN, Math.min(curMax, curMin + stepDelta));
        minSlider.value = String(nextMin);
        commitGoldRangeIfChanged(nextMin, curMax, false);
      } else {
        const nextMax = Math.max(curMin, Math.min(LEADERBOARD_GOLD_MAX, curMax + stepDelta));
        maxSlider.value = String(nextMax);
        commitGoldRangeIfChanged(curMin, nextMax, false);
      }
    };
    minSlider.addEventListener("keydown", (ev) => handleThumbKeydown("min", ev));
    maxSlider.addEventListener("keydown", (ev) => handleThumbKeydown("max", ev));

    // Dynamic thumb z-index on hover so overlapping handles (min === max) can expand in either direction
    rangeStage.addEventListener("pointermove", (ev) => {
      if (ev.buttons !== 0) return;
      const minPos = Number(minSlider.value);
      const maxPos = Number(maxSlider.value);
      if (minPos >= LEADERBOARD_GOLD_MAX - 0.5) {
        minSlider.style.zIndex = "4";
        maxSlider.style.zIndex = "3";
        return;
      }
      if (maxPos <= LEADERBOARD_GOLD_MIN + 0.5) {
        minSlider.style.zIndex = "3";
        maxSlider.style.zIndex = "4";
        return;
      }
      const hoverGold = clientXToGold(ev.clientX);
      const mid = (minPos + maxPos) / 2;
      if (hoverGold <= mid) {
        minSlider.style.zIndex = "4";
        maxSlider.style.zIndex = "3";
      } else {
        minSlider.style.zIndex = "3";
        maxSlider.style.zIndex = "4";
      }
    });

    // Click unfilled rail to jump & drag nearest thumb, or grab yellow fill to pan the whole window
    rangeStage.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      if (ev.target === minSlider || ev.target === maxSlider) return;

      const startMin = Number(minSlider.value);
      const startMax = Number(maxSlider.value);
      const startGold = clientXToGold(ev.clientX);
      const span = startMax - startMin;
      const canPan = ev.target === rangeFill && span >= 1 && !isFullGoldRange(Math.round(startMin), Math.round(startMax));

      ev.preventDefault();
      rangeStage.classList.add("is-dragging");
      try {
        rangeStage.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore if pointerId is not capturable
      }

      if (canPan) {
        rangeStage.classList.add("is-panning");
        const onPanMove = (moveEv: PointerEvent) => {
          const delta = clientXToGold(moveEv.clientX) - startGold;
          const nextMin = Math.max(LEADERBOARD_GOLD_MIN, Math.min(LEADERBOARD_GOLD_MAX - span, startMin + delta));
          const nextMax = nextMin + span;
          minSlider.value = String(nextMin);
          maxSlider.value = String(nextMax);
          commitGoldRangeIfChanged(nextMin, nextMax, true);
        };
        const onPanEnd = () => {
          rangeStage.classList.remove("is-dragging", "is-panning");
          window.removeEventListener("pointermove", onPanMove);
          window.removeEventListener("pointerup", onPanEnd);
          window.removeEventListener("pointercancel", onPanEnd);
          settleSliderThumbsToIntegers();
        };
        window.addEventListener("pointermove", onPanMove);
        window.addEventListener("pointerup", onPanEnd);
        window.addEventListener("pointercancel", onPanEnd);
        return;
      }

      const distMin = Math.abs(startGold - startMin);
      const distMax = Math.abs(startGold - startMax);
      const targetThumb: "min" | "max" =
        distMin < distMax || (distMin === distMax && startGold <= startMin) ? "min" : "max";

      const applyRailPos = (goldVal: number) => {
        if (targetThumb === "min") {
          const curMax = Number(maxSlider.value);
          const nextMin = Math.max(LEADERBOARD_GOLD_MIN, Math.min(curMax, goldVal));
          minSlider.value = String(nextMin);
          commitGoldRangeIfChanged(nextMin, curMax, true);
        } else {
          const curMin = Number(minSlider.value);
          const nextMax = Math.max(curMin, Math.min(LEADERBOARD_GOLD_MAX, goldVal));
          maxSlider.value = String(nextMax);
          commitGoldRangeIfChanged(curMin, nextMax, true);
        }
      };

      applyRailPos(startGold);
      (targetThumb === "min" ? minSlider : maxSlider).focus();

      const onRailMove = (moveEv: PointerEvent) => {
        applyRailPos(clientXToGold(moveEv.clientX));
      };
      const onRailEnd = () => {
        rangeStage.classList.remove("is-dragging");
        window.removeEventListener("pointermove", onRailMove);
        window.removeEventListener("pointerup", onRailEnd);
        window.removeEventListener("pointercancel", onRailEnd);
        settleSliderThumbsToIntegers();
      };
      window.addEventListener("pointermove", onRailMove);
      window.addEventListener("pointerup", onRailEnd);
      window.addEventListener("pointercancel", onRailEnd);
    });
  }

  resetGoldBtn?.addEventListener("click", () => {
    appStore.state.rankGoldMin = LEADERBOARD_GOLD_MIN;
    appStore.state.rankGoldMax = LEADERBOARD_GOLD_MAX;
    renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
  });

  root.querySelectorAll<HTMLButtonElement>("[data-lb-lims]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.lbLims as LimitedSFilterMode;
      appStore.state.rankLimitedS = next === "with" || next === "without" ? next : "all";
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-lb-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appStore.state.rankViewMode = (btn.dataset.lbView === "allTeams" ? "allTeams" : "perCarry") as LeaderboardViewMode;
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-lb-sort]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.lbSort as LeaderboardSortBy;
      appStore.state.rankSortBy = next === "dpr" || next === "efficiency" ? next : "dps";
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-lb-role]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appStore.state.rankRoleFilter = btn.dataset.lbRole || "ALL";
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-lb-elem]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appStore.state.rankElemFilter = btn.dataset.lbElem || "ALL";
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
  });

  const searchInput = root.querySelector<HTMLInputElement>("#lbSearchInput");
  if (searchInput) {
    searchInput.addEventListener("compositionstart", () => {
      lbSearchComposing = true;
    });
    searchInput.addEventListener("compositionend", () => {
      lbSearchComposing = false;
      appStore.state.rankSearch = searchInput.value;
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
    searchInput.addEventListener("input", () => {
      if (lbSearchComposing) return;
      appStore.state.rankSearch = searchInput.value;
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
  }

  // Kick off compute if needed, otherwise paint immediately
  const envKey = computeEnvCacheKey();
  if (!lbCacheResult || lbCacheKey !== envKey) {
    triggerLeaderboardCompute(root, sim, callbacks, false);
  } else {
    renderDynamicPartsInPlace(root, sim, callbacks);
  }
}
