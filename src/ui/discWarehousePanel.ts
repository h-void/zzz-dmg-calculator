// ============================================================================
// ZZZ v3.4 Drive Disc Warehouse, Exact Roll-Up EV & Battery Farming ROI (F2)
// ============================================================================
// Lazy-loaded via dynamic `import()` inside the Enka UID Showcase section
// as secondary sub-tabs ("驱动盘仓管 & 胚子评估" | "刷本 & 调律 ROI").
// Works both with Enka/Scanner disc pools AND standalone manual +0..+12 embryos!
// ============================================================================

import type { CleanupSubWeightMode } from "../data/cleanupDomains";
import { renderAgentAvatar, renderDiscVinyl } from "../data/enkaAssets";
import { CHAR_MAP, DISC_SETS } from "../data/store";
import {
  DISC_MAIN_ZH,
  DISC_SLOT4_MAINS,
  DISC_SLOT5_MAINS,
  DISC_SLOT6_MAINS,
  DISC_SUB_META,
  escHtml
} from "../engine/constants";
import {
  type DiscRollupEvResult,
  type DiscWarehouseBatchItem,
  type DiscWarehouseBatchResult,
  type EquippedDiscGapsResult,
  type FarmingAndTuningRoiResult,
  evaluateDiscRollupEV,
  evaluateEquippedDiscGaps,
  evaluateFarmingAndTuningROI
} from "../engine/discEvaluator";
import {
  enkaVault,
  loadDemoShowcaseIntoVault,
  saveEnkaVaultToStorage
} from "../enka/client";
import { type LangCode, localizeDOM } from "../i18n";
import type { DiscPiece, DiscSubKey } from "../types";
import { runWorkerEvalDiscWarehouse } from "../worker/workerClient";
import { appStore, saveWorkspaceToStorage, triggerRefreshUI } from "./appState";
import { runWithPreservedScroll } from "./scrollGuard";
import { showStudioToast } from "./shareAndMeta";

interface ManualEmbryoForm {
  slot: number;
  set: string;
  main: string;
  level: number;
  subKeys: [DiscSubKey | "", DiscSubKey | "", DiscSubKey | "", DiscSubKey | ""];
  subRolls: [number, number, number, number];
}

interface WarehouseUIState {
  filterSlot: string; // "ALL" | "1".."6"
  filterSet: string;
  filterAction: "ALL" | "equip_now" | "lock_and_roll" | "keep_backup" | "fodder";
  filterFlag: "ALL" | "locked" | "trash" | "unflagged";
  selectedPieceUid: string | null;
  batchLoading: boolean;
  batchKey: string;
  batchResult: DiscWarehouseBatchResult | null;
  farmingScope: "team" | "single";
  manualOpen: boolean;
  manualForm: ManualEmbryoForm;
  manualEv: DiscRollupEvResult | null;
}

const WH_STATE: WarehouseUIState = {
  filterSlot: "ALL",
  filterSet: "ALL",
  filterAction: "ALL",
  filterFlag: "ALL",
  selectedPieceUid: null,
  batchLoading: false,
  batchKey: "",
  batchResult: null,
  farmingScope: "team",
  manualOpen: false,
  manualForm: {
    slot: 1,
    set: "星碑",
    main: "HP_FLAT",
    level: 0,
    subKeys: ["CR", "CD", "DEF%", ""],
    subRolls: [1, 1, 1, 0]
  },
  manualEv: null
};

const SUB_ZH_MAP: Record<string, string> = Object.fromEntries(
  DISC_SUB_META.map((m) => [m.key, m.zh])
);

const ACTION_META: Record<
  DiscWarehouseBatchItem["recommendedAction"],
  { label: string; cls: string }
> = {
  equip_now: { label: "直接换装", cls: "b-ok" },
  lock_and_roll: { label: "锁定强化", cls: "b-info" },
  keep_backup: { label: "留作备件", cls: "b-warn" },
  fodder: { label: "建议分解", cls: "" }
};

function getValidTargetSlotIdx(): number {
  const saved = Number(appStore.state.warehouseTargetSlot ?? 0);
  if (appStore.state.slots[saved]?.cid && CHAR_MAP[appStore.state.slots[saved]!.cid]) {
    return saved;
  }
  const first = appStore.state.slots.findIndex((s) => Boolean(s?.cid && CHAR_MAP[s.cid]));
  return first >= 0 ? first : 0;
}

function getWeightMode(): CleanupSubWeightMode {
  return appStore.state.warehouseWeightMode === "uniform" ? "uniform" : "weighted";
}

function getMainOptionsForSlot(slotNum: number): string[] {
  if (slotNum === 1) return ["HP_FLAT"];
  if (slotNum === 2) return ["ATK_FLAT"];
  if (slotNum === 3) return ["DEF_FLAT"];
  if (slotNum === 4) return DISC_SLOT4_MAINS;
  if (slotNum === 5) return DISC_SLOT5_MAINS;
  return DISC_SLOT6_MAINS;
}

function buildManualPiece(form: ManualEmbryoForm, chElem: string): DiscPiece {
  const subs: Record<string, number> = {};
  for (let i = 0; i < 4; i++) {
    const k = form.subKeys[i];
    const r = Math.max(0, Math.min(6, Number(form.subRolls[i]) || 0));
    if (k && r > 0) {
      subs[k] = (subs[k] || 0) + r;
    }
  }
  return {
    uid: "manual_embryo_test",
    slot: form.slot,
    set: form.set,
    main: form.main,
    elemType: form.main === "ELEM" ? (chElem as any) : undefined,
    level: form.level,
    rarity: 4,
    mainScale: Number(((1 + form.level * 0.2) / 4.0).toFixed(4)),
    subs
  };
}

function fmtSignedPct(v: number, digits = 2): string {
  const p = (v || 0) * 100;
  return `${p >= 0 ? "+" : ""}${p.toFixed(digits)}%`;
}

function renderEvDetailCardHtml(ev: DiscRollupEvResult): string {
  const spanMin = Math.min(-0.02, ev.minDeltaPct);
  const spanMax = Math.max(0.03, ev.maxDeltaPct);
  const range = Math.max(0.01, spanMax - spanMin);
  const posOf = (x: number) => Math.max(0, Math.min(100, ((x - spanMin) / range) * 100));
  const zeroPos = posOf(0);
  const p10Pos = posOf(ev.p10DeltaPct);
  const p50Pos = posOf(ev.p50DeltaPct);
  const p90Pos = posOf(ev.p90DeltaPct);

  const verdictCls =
    ev.verdict === "equipped_ready" || ev.verdict === "must_roll"
      ? "b-ok"
      : ev.verdict === "roll_check"
        ? "b-info"
        : ev.verdict === "gamble"
          ? "b-warn"
          : "";

  const cpHtml =
    ev.checkpoints.length > 0
      ? `
        <div class="wh-cp-strip mono">
          ${ev.checkpoints
            .map(
              (cp) => `
            <span class="wh-cp-pill">
              +${cp.level} 检查点：需命中 ≥${cp.minGoodHitsNeeded} 有效 · 续强率 ${(cp.pContinue * 100).toFixed(0)}%
            </span>
          `
            )
            .join("")}
        </div>
      `
      : "";

  return `
    <div class="wh-ev-card">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <div class="row" style="gap:6px;flex-wrap:wrap;">
          ${renderDiscVinyl(ev.set, DISC_SETS[ev.set]?.name || ev.set, "disc-2xs")}
          <strong>[${ev.slot}号盘] ${escHtml(DISC_SETS[ev.set]?.name || ev.set)} · ${escHtml(ev.mainZh)} (+${ev.level})</strong>
          <span class="badge ${verdictCls}">${escHtml(ev.verdictLabel)}</span>
          ${ev.breaksFourPc ? `<span class="badge b-danger">⚠ 会破坏当前 4 件套</span>` : ""}
        </div>
        <span class="muted mono" style="font-size:11px;">
          解析穷举 <strong>${ev.exactStateCount}</strong> 态 (${ev.isThreeLiner ? "3词条胚" : "4词条胚"} · 剩 ${ev.remainingRolls} 次强化)
        </span>
      </div>

      <div class="wh-ev-kpis mono">
        <div class="wh-kpi">
          <span class="muted">超越现盘概率</span>
          <strong class="${ev.pBeatCurrent >= 0.4 ? "txt-ok" : ev.pBeatCurrent >= 0.15 ? "" : "txt-warn"}">${(ev.pBeatCurrent * 100).toFixed(1)}%</strong>
        </div>
        <div class="wh-kpi">
          <span class="muted">期望净提升 E[max(0,Δ)]</span>
          <strong class="${ev.expectedUpgradeGainPct >= 0.005 ? "txt-ok" : ""}">${fmtSignedPct(ev.expectedUpgradeGainPct)}</strong>
        </div>
        <div class="wh-kpi">
          <span class="muted">大提升 (≥+1%) 概率</span>
          <strong>${(ev.pBeatBy1Pct * 100).toFixed(1)}%</strong>
        </div>
        <div class="wh-kpi">
          <span class="muted">满级 SSS+ (≥5.5词)</span>
          <strong>${(ev.pTopTier * 100).toFixed(1)}%</strong>
        </div>
        <div class="wh-kpi">
          <span class="muted">有效词条期望</span>
          <strong>${ev.currentEffRolls} → ${ev.expectedFinalEffRolls} 词</strong>
        </div>
      </div>

      <div class="wh-dist-wrap">
        <div class="row" style="justify-content:space-between;font-size:11px;margin-bottom:4px;">
          <span class="muted">满级全队 DPS 变化分布（P10 / P50 / P90）</span>
          <span class="mono">
            P10 <strong>${fmtSignedPct(ev.p10DeltaPct)}</strong> · P50 <strong>${fmtSignedPct(ev.p50DeltaPct)}</strong> · P90 <strong class="txt-ok">${fmtSignedPct(ev.p90DeltaPct)}</strong> (极限 ${fmtSignedPct(ev.maxDeltaPct)})
          </span>
        </div>
        <div class="wh-dist-track">
          <div class="wh-dist-zero" style="left:${zeroPos.toFixed(1)}%;" title="现穿盘基准 (0%)"></div>
          <div class="wh-dist-band" style="left:${p10Pos.toFixed(1)}%;width:${Math.max(2, p90Pos - p10Pos).toFixed(1)}%;"></div>
          <div class="wh-dist-median" style="left:${p50Pos.toFixed(1)}%;" title="中位数 P50"></div>
        </div>
      </div>

      <div class="wh-stop-rule">${escHtml(ev.stopRuleText)}</div>
      ${cpHtml}
    </div>
  `;
}

function renderSlotGapsHtml(gaps: EquippedDiscGapsResult): string {
  return `
    <div class="card wh-gaps-panel">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <strong style="font-size:13.5px;">1–6 号位真伤毕业度短板雷达 · ${escHtml(gaps.agentName)}</strong>
          <div class="muted" style="font-size:11.5px;margin-top:2px;">
            基于当前整队编译核 + 队友边际灵敏度精算：识别每槽位距 6 词条毕业盘的真实全队 DPS 提升空间（激活 ${escHtml(gaps.fourPc)}4 + ${escHtml(gaps.twoPc)}2）
          </div>
        </div>
        <div class="row mono" style="gap:6px;flex-wrap:wrap;">
          <span class="badge b-info">相对 28 词理论 ${(gaps.vsRef28Pct * 100).toFixed(1)}%</span>
          <span class="badge">相对 36 词顶配 ${(gaps.vsRef36Pct * 100).toFixed(1)}%</span>
          <span class="badge b-warn">最大短板：${gaps.weakestSlot}号盘 (+${(gaps.slots[gaps.weakestSlot - 1]?.gapToGradPct * 100 || 0).toFixed(2)}%)</span>
        </div>
      </div>

      <div class="wh-gaps-grid">
        ${gaps.slots
          .map((sg) => {
            const isWeak = sg.priorityRank === 1;
            const barW = Math.max(6, Math.min(100, sg.graduationRatio * 100));
            const topSubs = sg.topDesiredSubs
              .map((x) => `${SUB_ZH_MAP[x.key] || x.key} +${(x.gainPerRollPct * 100).toFixed(2)}%`)
              .join(" · ");
            return `
              <div class="wh-gap-card ${isWeak ? "is-weakest" : ""}">
                <div class="row" style="justify-content:space-between;gap:4px;">
                  <div class="row" style="gap:5px;">
                    <span class="badge mono" data-no-i18n>0${sg.slot}</span>
                    ${renderDiscVinyl(sg.set, DISC_SETS[sg.set]?.name || sg.set, "disc-2xs")}
                    <strong>${escHtml(sg.mainZh)}</strong>
                  </div>
                  <span class="badge ${isWeak ? "b-warn" : sg.graduationRatio >= 0.85 ? "b-ok" : ""}" data-no-i18n>
                    ${isWeak ? "优先换" : `#${sg.priorityRank}`} · ${sg.grade}
                  </span>
                </div>
                <div class="wh-gap-bar-track"><div class="wh-gap-bar-fill" style="width:${barW.toFixed(1)}%;"></div></div>
                <div class="row mono" style="justify-content:space-between;font-size:11px;">
                  <span>等效 <strong>${sg.trueEquivRolls}</strong> 词 · 毕业度 <strong>${Math.round(sg.graduationRatio * 100)}%</strong></span>
                  <span class="${sg.gapToGradPct >= 0.015 ? "txt-warn" : "muted"}">可提 <strong>+${(sg.gapToGradPct * 100).toFixed(2)}%</strong></span>
                </div>
                <div class="muted mono" style="font-size:10.5px;margin-top:3px;" title="该槽位单条有效副词条对全队 DPS 的真实边际增幅">追词：${escHtml(topSubs)}</div>
              </div>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function renderManualEmbryoHtml(ch: any): string {
  const f = WH_STATE.manualForm;
  const setList = Object.values(DISC_SETS).filter((s) => s.id !== "无");
  const mainOpts = getMainOptionsForSlot(f.slot);
  if (!mainOpts.includes(f.main)) f.main = mainOpts[0];

  return `
    <div class="card wh-manual-panel">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <div>
          <strong>手动录入 +0~+12 胚子解析测算（无需同步 UID 也能用）</strong>
          <div class="muted" style="font-size:11.5px;">输入刚刷出的未满级胚子，毫秒级 100% 精确计算满级概率分布与止损线</div>
        </div>
        <button type="button" class="btn btn-xs ${WH_STATE.manualOpen ? "btn-primary" : "btn-tonal"}" id="whToggleManualBtn">
          ${WH_STATE.manualOpen ? "收起测算表单 ▲" : "展开测算一枚胚子 ▼"}
        </button>
      </div>

      ${
        WH_STATE.manualOpen
          ? `
        <div class="wh-manual-form" style="margin-top:10px;">
          <div class="ws-grid-4">
            <label class="ws-field"><span>槽位 (1–6)</span>
              <select id="whManSlot">
                ${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${f.slot === n ? "selected" : ""}>[${n}] 号盘</option>`).join("")}
              </select>
            </label>
            <label class="ws-field"><span>套装</span>
              <select id="whManSet">
                ${setList.map((s) => `<option value="${escHtml(s.id)}" ${f.set === s.id ? "selected" : ""}>${escHtml(s.name)}</option>`).join("")}
              </select>
            </label>
            <label class="ws-field"><span>主词条</span>
              <select id="whManMain" ${f.slot <= 3 ? "disabled" : ""}>
                ${mainOpts.map((m) => `<option value="${m}" ${f.main === m ? "selected" : ""}>${escHtml(DISC_MAIN_ZH[m] || m)}</option>`).join("")}
              </select>
            </label>
            <label class="ws-field"><span>当前强化等级</span>
              <select id="whManLevel">
                ${[0, 3, 6, 9, 12, 15].map((lv) => `<option value="${lv}" ${f.level === lv ? "selected" : ""}>+${lv} (剩 ${Math.floor((15 - lv) / 3)} 手)</option>`).join("")}
              </select>
            </label>
          </div>
          <div class="ws-grid-4" style="margin-top:8px;">
            ${[0, 1, 2, 3]
              .map(
                (i) => `
              <div class="wh-sub-pair">
                <label class="ws-field"><span>副词条 #${i + 1}${i === 3 ? " (空=3词条胚)" : ""}</span>
                  <select data-wh-man-sk="${i}">
                    <option value="">-- 无 --</option>
                    ${DISC_SUB_META.map((m) => `<option value="${m.key}" ${f.subKeys[i] === m.key ? "selected" : ""}>${escHtml(m.zh)}</option>`).join("")}
                  </select>
                </label>
                <label class="ws-field" style="width:68px;"><span>条数</span>
                  <input type="number" min="0" max="6" step="1" value="${f.subRolls[i]}" data-wh-man-sr="${i}">
                </label>
              </div>
            `
              )
              .join("")}
          </div>
          <div class="row" style="justify-content:flex-end;margin-top:8px;gap:8px;">
            <button type="button" class="btn btn-sm btn-primary" id="whRunManualEvBtn">立即精确解析评估（对 ${escHtml(ch.n)}）</button>
          </div>
          ${WH_STATE.manualEv ? `<div style="margin-top:10px;">${renderEvDetailCardHtml(WH_STATE.manualEv)}</div>` : ""}
        </div>
      `
          : ""
      }
    </div>
  `;
}

function renderWarehouseListHtml(batch: DiscWarehouseBatchResult | null, loading: boolean): string {
  const poolLen = enkaVault.discPool.length;
  if (poolLen === 0) {
    return `
      <div class="lb-empty-box">
        <div class="lb-empty-title">当前驱动盘池为空</div>
        <div class="lb-empty-sub">在「角色展柜」输入 UID 同步、粘贴扫描器 JSON，或直接载入内置 36 张真实驱动盘示例，即可体验全盘库分拣、胚子强化概率评估与锁盘/标垃圾管理。</div>
        <button type="button" class="btn btn-primary btn-sm" id="whLoadDemoBtn">载入 36 盘示例立即体验</button>
      </div>
    `;
  }

  if (loading || !batch) {
    return `
      <div class="lb-loading-box">
        <div class="lb-spinner" aria-hidden="true"></div>
        <div>
          <div class="lb-loading-title">正在按当前配队编译核批量精算 ${poolLen} 张驱动盘的强化期望…</div>
          <div class="lb-loading-sub">逐张解析穷举满级概率分布，自动分拣「直接换装 / 锁定强化 / 留作备件 / 建议分解」</div>
        </div>
      </div>
    `;
  }

  const setsInPool = [...new Set(batch.items.map((it) => it.piece.set))].filter(Boolean);
  const filtered = batch.items.filter((it) => {
    if (WH_STATE.filterSlot !== "ALL" && String(it.piece.slot || 1) !== WH_STATE.filterSlot) return false;
    if (WH_STATE.filterSet !== "ALL" && it.piece.set !== WH_STATE.filterSet) return false;
    if (WH_STATE.filterAction !== "ALL" && it.recommendedAction !== WH_STATE.filterAction) return false;
    if (WH_STATE.filterFlag === "locked" && !it.piece.locked) return false;
    if (WH_STATE.filterFlag === "trash" && !it.piece.trash) return false;
    if (WH_STATE.filterFlag === "unflagged" && (it.piece.locked || it.piece.trash)) return false;
    return true;
  });

  const selectedItem =
    filtered.find((it) => it.ev.pieceUid === WH_STATE.selectedPieceUid) ||
    batch.items.find((it) => it.ev.pieceUid === WH_STATE.selectedPieceUid) ||
    filtered[0] ||
    null;

  return `
    <div class="card wh-pool-panel">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <strong>本地驱动盘仓管分拣 · 共 ${batch.evaluatedCount} 张（耗时 ${batch.elapsedMs} ms）</strong>
          <div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap;">
            <span class="badge b-ok">直接换装 ${batch.countsByAction.equip_now}</span>
            <span class="badge b-info">锁定强化 ${batch.countsByAction.lock_and_roll}</span>
            <span class="badge b-warn">留作备件 ${batch.countsByAction.keep_backup}</span>
            <span class="badge">建议分解 ${batch.countsByAction.fodder}</span>
          </div>
        </div>
        <div class="row" style="gap:6px;flex-wrap:wrap;">
          <select id="whFilterSlot" aria-label="按槽位筛选">
            <option value="ALL" ${WH_STATE.filterSlot === "ALL" ? "selected" : ""}>全槽位 (1–6)</option>
            ${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${WH_STATE.filterSlot === String(n) ? "selected" : ""}>[${n}] 号盘</option>`).join("")}
          </select>
          <select id="whFilterSet" aria-label="按套装筛选">
            <option value="ALL" ${WH_STATE.filterSet === "ALL" ? "selected" : ""}>全部套装</option>
            ${setsInPool.map((sid) => `<option value="${escHtml(sid)}" ${WH_STATE.filterSet === sid ? "selected" : ""}>${escHtml(DISC_SETS[sid]?.name || sid)}</option>`).join("")}
          </select>
          <select id="whFilterAction" aria-label="按分拣建议筛选">
            <option value="ALL" ${WH_STATE.filterAction === "ALL" ? "selected" : ""}>全部分拣建议</option>
            <option value="equip_now" ${WH_STATE.filterAction === "equip_now" ? "selected" : ""}>直接换装</option>
            <option value="lock_and_roll" ${WH_STATE.filterAction === "lock_and_roll" ? "selected" : ""}>锁定强化</option>
            <option value="keep_backup" ${WH_STATE.filterAction === "keep_backup" ? "selected" : ""}>留作备件</option>
            <option value="fodder" ${WH_STATE.filterAction === "fodder" ? "selected" : ""}>建议分解</option>
          </select>
          <select id="whFilterFlag" aria-label="按标记筛选">
            <option value="ALL" ${WH_STATE.filterFlag === "ALL" ? "selected" : ""}>全部标记</option>
            <option value="locked" ${WH_STATE.filterFlag === "locked" ? "selected" : ""}>已锁定</option>
            <option value="trash" ${WH_STATE.filterFlag === "trash" ? "selected" : ""}>已标垃圾</option>
            <option value="unflagged" ${WH_STATE.filterFlag === "unflagged" ? "selected" : ""}>未标记</option>
          </select>
        </div>
      </div>

      ${selectedItem ? renderEvDetailCardHtml(selectedItem.ev) : ""}

      <div class="wh-disc-list" style="margin-top:10px;">
        ${
          filtered.length === 0
            ? `<div class="muted" style="padding:14px;text-align:center;">没有符合当前筛选条件的驱动盘。</div>`
            : filtered
                .slice(0, 60)
                .map((it) => {
                  const act = ACTION_META[it.recommendedAction];
                  const isSel = selectedItem?.ev.pieceUid === it.ev.pieceUid;
                  const subLine = Object.entries(it.piece.subs || {})
                    .filter(([, v]) => Number(v) > 0)
                    .map(([k, v]) => `${SUB_ZH_MAP[k] || k}×${Number(v).toFixed(1).replace(/\.0$/, "")}`)
                    .join(" · ");
                  const ownerName = it.piece.equippedBy ? CHAR_MAP[it.piece.equippedBy]?.n : "";
                  return `
                    <div class="wh-disc-row ${isSel ? "is-selected" : ""} ${it.piece.trash ? "is-trash" : ""}" data-wh-pick="${escHtml(it.ev.pieceUid)}">
                      <div class="wh-disc-left">
                        <span class="badge mono" data-no-i18n>0${it.ev.slot}</span>
                        ${renderDiscVinyl(it.ev.set, DISC_SETS[it.ev.set]?.name || it.ev.set, "disc-2xs")}
                        <div class="wh-disc-copy">
                          <div class="row" style="gap:5px;flex-wrap:wrap;">
                            <strong>${escHtml(DISC_SETS[it.ev.set]?.name || it.ev.set)} · ${escHtml(it.ev.mainZh)}</strong>
                            <span class="mono muted" style="font-size:11px;">+${it.ev.level}</span>
                            <span class="badge ${act.cls}">${act.label}</span>
                            ${ownerName ? `<span class="badge">穿戴：${escHtml(ownerName)}</span>` : ""}
                          </div>
                          <div class="muted mono" style="font-size:11px;">${escHtml(subLine || "无副词条")}</div>
                        </div>
                      </div>
                      <div class="wh-disc-right mono">
                        <div class="wh-disc-metric">
                          <span class="${it.ev.pBeatCurrent >= 0.3 ? "txt-ok" : ""}">超越 ${(it.ev.pBeatCurrent * 100).toFixed(0)}%</span>
                          <span>E[提] ${fmtSignedPct(it.ev.expectedUpgradeGainPct)}</span>
                        </div>
                        <div class="row" style="gap:4px;">
                          <button type="button" class="btn btn-xs ${it.piece.locked ? "btn-primary" : ""}" data-wh-lock="${escHtml(it.ev.pieceUid)}" title="锁定保护此盘">${it.piece.locked ? "已锁" : "锁定"}</button>
                          <button type="button" class="btn btn-xs ${it.piece.trash ? "btn-danger" : ""}" data-wh-trash="${escHtml(it.ev.pieceUid)}" title="标记为可分解垃圾盘">${it.piece.trash ? "已标废" : "标废"}</button>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join("")
        }
      </div>
    </div>
  `;
}

function renderFarmingTabHtml(roi: FarmingAndTuningRoiResult): string {
  const maxEv = Math.max(1e-5, roi.domains[0]?.evGainPctPer60Battery || 1e-5);
  return `
    <div class="wh-farming-wrap">
      <div class="card" style="margin-bottom:12px;">
        <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div>
            <strong style="font-size:14px;">定期清剿 / 区域巡防 · 60 电量刷本 ROI 排行（全 16 副本）</strong>
            <div class="muted" style="font-size:11.5px;margin-top:2px;">${escHtml(roi.topDomainSummary)}</div>
          </div>
          <div class="lb-seg-group" role="group" aria-label="刷本评估范围">
            <button type="button" class="lb-seg-btn ${WH_STATE.farmingScope === "team" ? "active" : ""}" data-wh-farm-scope="team">全队 3 人共享收益</button>
            <button type="button" class="lb-seg-btn ${WH_STATE.farmingScope === "single" ? "active" : ""}" data-wh-farm-scope="single">仅当前槽位单人</button>
          </div>
        </div>

        <div class="wh-domain-list">
          ${roi.domains
            .slice(0, 10)
            .map((d) => {
              const wPct = Math.min(100, (d.evGainPctPer60Battery / maxEv) * 100);
              const agentsTxt = d.byAgent
                .map((a) => `${a.agentName}(${a.matchedSets.join("/")})`)
                .join(" · ");
              return `
                <div class="wh-domain-row ${d.rank === 1 ? "is-top" : ""}">
                  <div class="wh-dom-rank mono" data-no-i18n>#${d.rank}</div>
                  <div class="wh-dom-sets">
                    ${renderDiscVinyl(d.domain.sets[0], d.domain.sets[0], "disc-2xs")}
                    ${renderDiscVinyl(d.domain.sets[1], d.domain.sets[1], "disc-2xs")}
                  </div>
                  <div class="wh-dom-info">
                    <div class="row" style="gap:6px;flex-wrap:wrap;">
                      <strong>${escHtml(d.domain.name)}</strong>
                      <span class="badge mono">${escHtml(d.domain.sets[0])} + ${escHtml(d.domain.sets[1])}</span>
                      ${agentsTxt ? `<span class="muted" style="font-size:11px;">受益：${escHtml(agentsTxt)}</span>` : `<span class="muted" style="font-size:11px;">当前未穿此本套装</span>`}
                    </div>
                    <div class="rank-bar-bg" style="margin-top:4px;"><div class="rank-bar-fill" style="width:${wPct.toFixed(1)}%;"></div></div>
                  </div>
                  <div class="wh-dom-nums mono">
                    <strong>+${(d.evGainPctPer60Battery * 100).toFixed(3)}% / 60电</strong>
                    <span class="muted" style="font-size:11px;">
                      出货率 ${(d.pAnyUpgradePer60Battery * 100).toFixed(1)}%${d.expectedDaysFor1PctGain ? ` · 约 ${d.expectedDaysFor1PctGain} 天/+1%` : ""}
                    </span>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      </div>

      <div class="card">
        <div style="margin-bottom:8px;">
          <strong style="font-size:14px;">音像店「调律校音器」4 / 5 / 6 号位定向合成 ROI 矩阵</strong>
          <div class="muted" style="font-size:11.5px;margin-top:2px;">${escHtml(roi.topCalibratorSummary)}</div>
        </div>
        ${
          roi.tuningCalibrator.length === 0
            ? `<div class="muted" style="padding:12px;">当前角色 4/5/6 号盘已极度毕业，暂无高收益定向合成目标。</div>`
            : `
          <div class="wh-cal-grid">
            ${roi.tuningCalibrator
              .slice(0, 9)
              .map(
                (c) => `
              <div class="wh-cal-card ${c.rank === 1 ? "is-top" : ""}">
                <div class="row" style="justify-content:space-between;gap:6px;">
                  <div class="row" style="gap:5px;">
                    <span class="badge ${c.rank === 1 ? "b-ok" : "b-info"} mono" data-no-i18n>#${c.rank}</span>
                    <strong>${escHtml(c.agentName)} · [${c.slot}号·${escHtml(c.mainZh)}]</strong>
                  </div>
                  ${renderDiscVinyl(c.set, c.setName, "disc-2xs")}
                </div>
                <div class="muted" style="font-size:11px;margin:4px 0;">${escHtml(c.setName)}</div>
                <div class="row mono" style="justify-content:space-between;font-size:11.5px;">
                  <strong class="txt-ok">+${(c.evGainPctPerCalibrator * 100).toFixed(2)}% / 校音器</strong>
                  <span class="muted">超越 ${(c.pBeatCurrent * 100).toFixed(1)}%</span>
                </div>
              </div>
            `
              )
              .join("")}
          </div>
        `
        }
      </div>
    </div>
  `;
}

export function renderDiscWarehouseSubView(
  container: HTMLElement,
  mode: "warehouse" | "farming"
): void {
  const activeSlots = [0, 1, 2].filter((idx) => Boolean(appStore.state.slots[idx]?.cid && CHAR_MAP[appStore.state.slots[idx]!.cid]));
  if (activeSlots.length === 0) {
    container.innerHTML = `<div class="lb-empty-box"><div class="lb-empty-title">请先在工作台上阵至少 1 名代理人</div></div>`;
    return;
  }

  const targetSlotIdx = getValidTargetSlotIdx();
  appStore.state.warehouseTargetSlot = targetSlotIdx;
  const weightMode = getWeightMode();
  const targetCh = CHAR_MAP[appStore.state.slots[targetSlotIdx]!.cid];

  // Sync default set on manual embryo form to match target agent's 4pc
  if (!DISC_SETS[WH_STATE.manualForm.set]) {
    WH_STATE.manualForm.set = appStore.state.slots[targetSlotIdx]?.fourPc || targetCh.def4pc || "啄木";
  }

  const headerHtml = `
    <div class="wh-top-bar">
      <div class="pill-bar">
        <span style="font-size:12px;font-weight:700;">评估目标槽位：</span>
        ${activeSlots
          .map((idx) => {
            const ch = CHAR_MAP[appStore.state.slots[idx]!.cid];
            return `<button type="button" class="pill pill-with-av ${idx === targetSlotIdx ? "active" : ""}" aria-pressed="${idx === targetSlotIdx}" data-wh-slot="${idx}">${renderAgentAvatar(ch.id, ch.n, ch.eb, "av-2xs")}<span>${idx + 1}号 · ${escHtml(ch.n)}</span></button>`;
          })
          .join("")}
      </div>
      <div class="row" style="gap:6px;align-items:center;">
        <span class="muted" style="font-size:11.5px;">副词条出率口径：</span>
        <div class="lb-seg-group" role="group" aria-label="副词条出现权重口径">
          <button type="button" class="lb-seg-btn ${weightMode === "weighted" ? "active" : ""}" aria-pressed="${weightMode === "weighted"}" data-wh-wmode="weighted" title="按社区实测权重（固定词条偏高，双暴偏低）">实测权重</button>
          <button type="button" class="lb-seg-btn ${weightMode === "uniform" ? "active" : ""}" aria-pressed="${weightMode === "uniform"}" data-wh-wmode="uniform" title="所有合法副词条等概率">理论等权</button>
        </div>
      </div>
    </div>
  `;

  let bodyHtml = "";
  if (mode === "warehouse") {
    const gaps = evaluateEquippedDiscGaps(appStore.state.slots, targetSlotIdx, appStore.state.env, { weightMode });
    const curBatchKey = `${targetSlotIdx}|${targetCh.id}|${weightMode}|${enkaVault.discPool.length}|${appStore.state.env.enemyDef}|${appStore.state.env.stageId}|${appStore.state.slots[targetSlotIdx]?.fourPc}|${appStore.state.slots[targetSlotIdx]?.buildMode}`;
    if (enkaVault.discPool.length > 0 && WH_STATE.batchKey !== curBatchKey) {
      WH_STATE.batchKey = curBatchKey;
      WH_STATE.batchLoading = true;
      const mySeq = ++(WH_STATE as any)._batchSeq || ((WH_STATE as any)._batchSeq = 1);
      void runWorkerEvalDiscWarehouse({
        discPool: enkaVault.discPool,
        slots: appStore.state.slots,
        targetSlotIdx,
        env: appStore.state.env,
        weightMode,
        excludeCurrentlyEquippedByTarget: false
      })
        .then(({ result }) => {
          if (mySeq !== (WH_STATE as any)._batchSeq) return;
          WH_STATE.batchResult = result;
          WH_STATE.batchLoading = false;
          const curHost = document.getElementById("enkaSubViewHost");
          if (curHost && appStore.state.enkaSubTab === "warehouse") {
            renderDiscWarehouseSubView(curHost, "warehouse");
          }
        })
        .catch((err: any) => {
          if (mySeq !== (WH_STATE as any)._batchSeq || err?.cancelled) return;
          WH_STATE.batchLoading = false;
          WH_STATE.batchKey = "";
          const curHost = document.getElementById("enkaSubViewHost");
          if (curHost && appStore.state.enkaSubTab === "warehouse") {
            renderDiscWarehouseSubView(curHost, "warehouse");
          }
        });
    }

    bodyHtml = `
      ${headerHtml}
      ${renderSlotGapsHtml(gaps)}
      ${renderManualEmbryoHtml(targetCh)}
      ${renderWarehouseListHtml(WH_STATE.batchResult, WH_STATE.batchLoading)}
    `;
  } else {
    const scopeSlots = WH_STATE.farmingScope === "single" ? [targetSlotIdx] : activeSlots;
    const roi = evaluateFarmingAndTuningROI(appStore.state.slots, appStore.state.env, scopeSlots, { weightMode });
    bodyHtml = `
      ${headerHtml}
      ${renderFarmingTabHtml(roi)}
    `;
  }

  runWithPreservedScroll(
    () => {
      container.innerHTML = bodyHtml;
      bindWarehouseEvents(container, mode, targetSlotIdx, targetCh);
      const lang: LangCode = appStore.state.lang || "zh";
      if (lang !== "zh") localizeDOM(container, lang);
    },
    { lockEls: [container] }
  );
}

function findPoolDiscByUid(uid: string): DiscPiece | undefined {
  return enkaVault.discPool.find((d, i) => String(d.uid || `slot${d.slot || 1}_${d.set}_${d.main}`) === uid || String(d.uid || i) === uid);
}

function bindWarehouseEvents(
  root: HTMLElement,
  mode: "warehouse" | "farming",
  targetSlotIdx: number,
  targetCh: any
): void {
  const rerender = () => renderDiscWarehouseSubView(root, mode);

  root.querySelectorAll<HTMLButtonElement>("[data-wh-slot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appStore.state.warehouseTargetSlot = Number(btn.dataset.whSlot) || 0;
      WH_STATE.batchKey = "";
      WH_STATE.manualEv = null;
      saveWorkspaceToStorage();
      rerender();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-wh-wmode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appStore.state.warehouseWeightMode = btn.dataset.whWmode === "uniform" ? "uniform" : "weighted";
      WH_STATE.batchKey = "";
      WH_STATE.manualEv = null;
      saveWorkspaceToStorage();
      rerender();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-wh-farm-scope]").forEach((btn) => {
    btn.addEventListener("click", () => {
      WH_STATE.farmingScope = btn.dataset.whFarmScope === "single" ? "single" : "team";
      rerender();
    });
  });

  root.querySelector("#whToggleManualBtn")?.addEventListener("click", () => {
    WH_STATE.manualOpen = !WH_STATE.manualOpen;
    rerender();
  });

  root.querySelector<HTMLSelectElement>("#whManSlot")?.addEventListener("change", (e) => {
    const nextSlot = Number((e.currentTarget as HTMLSelectElement).value) || 1;
    WH_STATE.manualForm.slot = nextSlot;
    WH_STATE.manualForm.main = getMainOptionsForSlot(nextSlot)[0];
    WH_STATE.manualEv = null;
    rerender();
  });
  root.querySelector<HTMLSelectElement>("#whManSet")?.addEventListener("change", (e) => {
    WH_STATE.manualForm.set = (e.currentTarget as HTMLSelectElement).value;
  });
  root.querySelector<HTMLSelectElement>("#whManMain")?.addEventListener("change", (e) => {
    WH_STATE.manualForm.main = (e.currentTarget as HTMLSelectElement).value;
  });
  root.querySelector<HTMLSelectElement>("#whManLevel")?.addEventListener("change", (e) => {
    WH_STATE.manualForm.level = Number((e.currentTarget as HTMLSelectElement).value) || 0;
  });
  root.querySelectorAll<HTMLSelectElement>("[data-wh-man-sk]").forEach((sel) => {
    sel.addEventListener("change", () => {
      const i = Number(sel.dataset.whManSk);
      const val = sel.value as DiscSubKey | "";
      WH_STATE.manualForm.subKeys[i] = val;
      if (val && WH_STATE.manualForm.subRolls[i] <= 0) WH_STATE.manualForm.subRolls[i] = 1;
      if (!val) WH_STATE.manualForm.subRolls[i] = 0;
    });
  });
  root.querySelectorAll<HTMLInputElement>("[data-wh-man-sr]").forEach((inp) => {
    inp.addEventListener("change", () => {
      const i = Number(inp.dataset.whManSr);
      WH_STATE.manualForm.subRolls[i] = Math.max(0, Math.min(6, Number(inp.value) || 0));
    });
  });

  root.querySelector("#whRunManualEvBtn")?.addEventListener("click", () => {
    const piece = buildManualPiece(WH_STATE.manualForm, targetCh.eb);
    WH_STATE.manualEv = evaluateDiscRollupEV(piece, appStore.state.slots, targetSlotIdx, appStore.state.env, {
      weightMode: getWeightMode()
    });
    rerender();
  });

  root.querySelector("#whLoadDemoBtn")?.addEventListener("click", () => {
    loadDemoShowcaseIntoVault();
    WH_STATE.batchKey = "";
    showStudioToast("✓ 已载入 36 张真实驱动盘示例，正在批量评估…", { tone: "ok" });
    triggerRefreshUI();
  });

  root.querySelector<HTMLSelectElement>("#whFilterSlot")?.addEventListener("change", (e) => {
    WH_STATE.filterSlot = (e.currentTarget as HTMLSelectElement).value;
    rerender();
  });
  root.querySelector<HTMLSelectElement>("#whFilterSet")?.addEventListener("change", (e) => {
    WH_STATE.filterSet = (e.currentTarget as HTMLSelectElement).value;
    rerender();
  });
  root.querySelector<HTMLSelectElement>("#whFilterAction")?.addEventListener("change", (e) => {
    WH_STATE.filterAction = (e.currentTarget as HTMLSelectElement).value as any;
    rerender();
  });
  root.querySelector<HTMLSelectElement>("#whFilterFlag")?.addEventListener("change", (e) => {
    WH_STATE.filterFlag = (e.currentTarget as HTMLSelectElement).value as any;
    rerender();
  });

  root.querySelectorAll<HTMLElement>("[data-wh-pick]").forEach((row) => {
    row.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      WH_STATE.selectedPieceUid = row.dataset.whPick || null;
      rerender();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-wh-lock]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const uid = btn.dataset.whLock || "";
      const p = findPoolDiscByUid(uid);
      if (!p) return;
      p.locked = !p.locked;
      if (p.locked) p.trash = false;
      saveEnkaVaultToStorage();
      rerender();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-wh-trash]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const uid = btn.dataset.whTrash || "";
      const p = findPoolDiscByUid(uid);
      if (!p) return;
      p.trash = !p.trash;
      if (p.trash) p.locked = false;
      saveEnkaVaultToStorage();
      rerender();
    });
  });
}
