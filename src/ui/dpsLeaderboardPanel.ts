// ============================================================================
// ZZZ v3.4 Gold-Cost & Limited-S DPS Leaderboard Panel (Gensri-Style)
// ============================================================================
// Single unified leaderboard with in-place Gold Budget pills, Limited-S
// filter option (All / With Limited S / Without Limited S), Per-Carry vs
// All-Teams toggle, live current-squad rank pinning, and 1-click apply.
// ============================================================================

import { BANGBOO_MAP, CHAR_MAP, SC_WEPS, STAGE_BUFFS, customDB, deepClone } from "../data/store";
import { getElemAccentHex, renderAgentAvatar } from "../data/enkaAssets";
import { ALL_ELEMENTS, escHtml } from "../engine/constants";
import {
  GOLD_BUCKETS,
  type GoldBucketId,
  type GoldMatchMode,
  type LeaderboardComputeResult,
  type LeaderboardEntry,
  type LeaderboardFilter,
  type LeaderboardSortBy,
  type LeaderboardViewMode,
  type LimitedSFilterMode,
  type RankedLeaderboardRow,
  computeDpsLeaderboard,
  computeGoldBucketCounts,
  filterAndRankLeaderboard,
  getEntrySortMetric,
  matchesGoldBucket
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
  const rawBucket = (st.rankGoldBucket || "all") as GoldBucketId;
  const validBucket = GOLD_BUCKETS.some((b) => b.id === rawBucket) ? rawBucket : "all";
  return {
    goldBucket: validBucket,
    goldMode: st.rankGoldMode === "max" ? "max" : "exact",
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
  const matchesGold = matchesGoldBucket(bd.totalGold, filter.goldBucket, filter.goldMode);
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
        const bObj = GOLD_BUCKETS.find((b) => b.id === filter.goldBucket);
        reasons.push(`金数(${bd.totalGold}金)不在「${filter.goldMode === "max" ? "≤" : ""}${bObj?.label || filter.goldBucket}」`);
      }
      if (!matchesLim) {
        reasons.push(bd.hasLimitedS ? "含限定S" : "不含限定S");
      }
      if (!matchesRole) reasons.push(`主C特性(${carryCh?.p || ""})`);
      if (!matchesElem) reasons.push(`主C属性(${ELEM_ZH[carryCh?.eb || ""] || ""})`);

      // Compute rank against unfiltered global pool
      const allRanked = filterAndRankLeaderboard(entries, {
        ...filter,
        goldBucket: "all",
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
          <div class="lb-loading-sub">按当前敌人/首领、场地增益、词条数与合轴模型同步计算 ~400 套全分段配置（完成后切换金数与限定S筛选 0ms 瞬切）</div>
        </div>
      </div>
    `;
  }
  if (lbErrorMsg) {
    return `<div class="lb-empty-box">排行推演异常：${escHtml(lbErrorMsg)}</div>`;
  }
  if (rankedRows.length === 0) {
    const hint =
      filter.limitedS === "without" && filter.goldBucket !== "all" && filter.goldBucket !== "0" && filter.goldBucket !== "1" && filter.goldBucket !== "2"
        ? "提示：「不含限定S（零限平民）」队伍最高仅需 0~2 金（全免费/常驻/3.1自选角色 + 少量限定音擎），可切换到「全金数 / 0金 / 1金 / 2金」或切回「全部队伍」查看高金配队。"
        : "没有符合当前筛选条件的配队，请放宽金数、限定S、特性或搜索关键词。";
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
                    <span>${escHtml(e.bangbooName)}</span>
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

function renderDynamicPartsInPlace(
  root: HTMLElement,
  sim: any,
  callbacks: LeaderboardPanelCallbacks
): void {
  const filter = getFilterFromState();
  const entries = lbCacheResult?.entries || [];
  const goldCounts = computeGoldBucketCounts(entries, filter);
  const rankedRows = filterAndRankLeaderboard(entries, filter);

  // 1) Update gold pill counts & active state
  root.querySelectorAll<HTMLButtonElement>("[data-lb-gold]").forEach((btn) => {
    const gid = (btn.dataset.lbGold || "all") as GoldBucketId;
    const cnt = goldCounts[gid] ?? 0;
    btn.classList.toggle("active", filter.goldBucket === gid);
    btn.classList.toggle("is-zero", !lbLoading && cnt === 0 && gid !== filter.goldBucket);
    const cntEl = btn.querySelector<HTMLElement>(".lb-pill-cnt");
    if (cntEl) cntEl.textContent = lbLoading ? "…" : String(cnt);
  });

  // 2) Update segmented toggles active state
  root.querySelectorAll<HTMLButtonElement>("[data-lb-gold-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lbGoldMode === filter.goldMode);
  });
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
      if (mySeq !== lbSeq) return;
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
  const stageName = STAGE_BUFFS[env.stageId || "none"]?.n || "无额外场地增益";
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
        <div class="lb-filter-row lb-filter-gold-row">
          <span class="lb-filter-lbl">金数挡位</span>
          <div class="lb-pill-group lb-gold-pills" role="group" aria-label="限定金数筛选">
            ${GOLD_BUCKETS.map(
              (b) => `
              <button type="button" class="lb-pill ${filter.goldBucket === b.id ? "active" : ""}" data-lb-gold="${b.id}">
                <span>${escHtml(b.label)}</span>
                <span class="lb-pill-cnt mono" data-no-i18n>…</span>
              </button>
            `
            ).join("")}
          </div>
          <div class="lb-seg-group lb-gold-mode" role="group" aria-label="金数匹配方式" title="同金(=)：仅对比该金数档位；预算内(≤)：展示该金数预算内全部更低金强队">
            <button type="button" class="lb-seg-btn ${filter.goldMode === "exact" ? "active" : ""}" data-lb-gold-mode="exact">同金 =</button>
            <button type="button" class="lb-seg-btn ${filter.goldMode === "max" ? "active" : ""}" data-lb-gold-mode="max">预算内 ≤</button>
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

  root.querySelectorAll<HTMLButtonElement>("[data-lb-gold]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appStore.state.rankGoldBucket = (btn.dataset.lbGold || "all") as GoldBucketId;
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-lb-gold-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appStore.state.rankGoldMode = (btn.dataset.lbGoldMode === "max" ? "max" : "exact") as GoldMatchMode;
      renderDynamicPartsInPlace(root, appStore.lastSimResult || sim, callbacks);
    });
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
