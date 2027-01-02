// ============================================================================
// Reusable Searchable Visual Equipment Picker Modals (W-Engines & Bangboos)
// IME-Safe, Keyboard-Accessible, Focus-Trapped, i18n-Ready
// ============================================================================

import { BANGBOOS, CHAR_MAP, SC_CHARS, SC_WEPS, WEP_LIST, customDB } from "../data/store";
import { renderBangbooAvatar, renderWeaponThumb } from "../data/enkaAssets";
import { ALL_ELEMENTS, ALL_SPECIALTIES, SN_ZH, escHtml } from "../engine/constants";
import { getDefaultBangbooStar, resolveScaledBangboo } from "../engine/simulator";
import { type LangCode, localizeDOM, translateText } from "../i18n";
import type { AgentDef, BangbooDef, SpecialtyCode, WEngineDef } from "../types";
import { appStore } from "./appState";
import { attachFocusTrap, focusFirstIn, pushAppFrameInert, restoreFocusSafe } from "./studioDialog";

export interface WeaponPickerOptions {
  /** Modal heading (auto-generated from agent when omitted) */
  title?: string;
  /** Optional subtitle under heading */
  subtitle?: string;
  /** Currently equipped W-Engine ID */
  currentWid?: string | null;
  /** Agent ID (resolves specialty, signature W-Engine & candidate priority via CHAR_MAP) */
  agentId?: string | null;
  /** Direct AgentDef override if caller already holds it */
  agent?: AgentDef | null;
  /** Optional specialty filter override when no agent is provided (e.g. "Attack", "ALL") */
  specialty?: SpecialtyCode | string | null;
  /** Initial cross-specialty toggle state (auto-enabled if currentWid is cross-specialty) */
  allowCrossWep?: boolean;
  /** Element to restore focus to when modal closes */
  returnFocusEl?: HTMLElement | null;
  /** Invoked when a W-Engine card is selected */
  onSelect: (wid: string) => void;
}

export interface BangbooPickerOptions {
  /** Modal heading (defaults to "选择 4 号位邦布") */
  title?: string;
  /** Optional subtitle under heading */
  subtitle?: string;
  /** Currently selected Bangboo ID (including "none") */
  currentBid?: string | null;
  /** Current star rank (1..5) for previewing live scaled buffs on the equipped Bangboo */
  currentStar?: number;
  /** Whether to show the "不携带邦布" card (defaults to true) */
  allowNone?: boolean;
  /** Optional squad elements for "适配" matching (auto-derived from appStore.state.slots when omitted) */
  squadElems?: string[];
  /** Optional squad factions/camps for "适配" matching (auto-derived from appStore.state.slots when omitted) */
  squadCamps?: string[];
  /** Element to restore focus to when modal closes */
  returnFocusEl?: HTMLElement | null;
  /** Invoked when a Bangboo card (or "none") is selected */
  onSelect: (bid: string) => void;
}

const MODAL_ID = "studioEquipmentPickerModal";

let activeCleanup: (() => void) | null = null;

/**
 * Returns true while either the W-Engine or Bangboo visual picker modal is open.
 */
export function isEquipmentPickerOpen(): boolean {
  return activeCleanup !== null;
}

/**
 * Closes any currently open W-Engine or Bangboo picker modal and restores focus safely.
 */
export function closeEquipmentPicker(): void {
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }
}

function getOrCreateEquipmentPickerHost(): HTMLElement {
  let host = document.getElementById(MODAL_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = MODAL_ID;
    host.className = "ws-modal agent-picker-modal eqp-picker-modal";
    host.hidden = true;
    document.body.appendChild(host);
  }
  return host;
}

const RARITY_ORDER: Record<string, number> = { S: 0, A: 1, B: 2 };

const ELEM_ZH_MAP: Record<string, string> = Object.fromEntries(
  ALL_ELEMENTS.map((e) => [e.eb, e.zh])
);

/** Supplemental EN aliases for newer v2.x/v3.4 Bangboos so English search works 100% */
const BANGBOO_EN_ALIASES: Record<string, string> = {
  none: "None No Bangboo Baseline",
  b_snap: "Snap",
  b_butler: "Butler",
  b_resonaboo: "Resonaboo",
  b_sharkboo: "Sharkboo",
  b_plugboo: "Plugboo",
  b_rocketboo: "Rocketboo",
  b_revolver: "Bangvolver Revolverboo",
  b_gulliver: "Agent Gulliver",
  b_robin: "Robin",
  b_belion: "Belion",
  b_mercury: "Mercury",
  b_cui: "Officer Cui",
  b_redmoccus: "Red Moccus",
  b_amillion: "Amillion",
  b_knightboo: "Knightboo",
  b_sumoboo: "Sumoboo",
  b_avocaboo: "Avocaboo",
  b_sleepwalker: "Sleepwalkerboo",
  b_pompom: "Pom-Pom PomPom",
  b_ariel: "Ariel",
  b_sprout: "Sprout",
  b_ultrajake: "Ultra Jake",
  b_biggestfan: "Biggest Fan",
  b_birkblick: "Birkblick",
  b_esme: "Miss Esme",
  b_safety: "Safety",
  b_excaliboo: "Excaliboo",
  b_booltergeist: "Booltergeist",
  b_overtimeboo: "Overtimeboo"
};

/**
 * Formats a compact W-Engine base stat + substat readout (handles both ATK and Armorer Base DEF).
 */
export function formatWeaponStatSummary(w: WEngineDef): string {
  const baseStr =
    w.bdef && !w.batk ? `基防 ${Math.round(w.bdef)}` : `基础 ${Math.round(w.batk || 0)}`;
  if (!w.sn || !w.sv) return baseStr;
  if (w.sn === "Anomaly Proficiency") {
    return `${baseStr} · 精通 +${Math.round(w.sv)}`;
  }
  const subLabel = SN_ZH[w.sn] || w.sn;
  const pct = w.sv * 100;
  const pctStr = Number.isInteger(pct) ? String(pct) : pct.toFixed(1).replace(/\.0$/, "");
  return `${baseStr} · ${subLabel} +${pctStr}%`;
}

/**
 * Formats a compact combat buff summary for a Bangboo at a given star rank (defaults to S=1★ / A=5★).
 */
export function formatBangbooEffectSummary(bb: BangbooDef, star?: number): string {
  if (!bb || bb.id === "none") {
    return "不计入 4 号位邦布增益、异常积蓄与连携直伤";
  }
  const scaled = resolveScaledBangboo(bb, star ?? getDefaultBangbooStar(bb));
  const parts: string[] = [];
  if (scaled.id === "b_sleepwalker" && scaled.sleepwalkerMult) {
    parts.push(`挽昼独立+${((scaled.sleepwalkerMult - 1) * 100).toFixed(2).replace(/\.?0+$/, "")}%`);
  }
  if (scaled.id === "b_pompom" && scaled.pompomMult) {
    parts.push(`未知之域独立+${((scaled.pompomMult - 1) * 100).toFixed(2).replace(/\.?0+$/, "")}%`);
  }
  if ((scaled.teamDmg || 0) > 0) parts.push(`增伤+${(scaled.teamDmg * 100).toFixed(1)}%`);
  if ((scaled.teamAtkFlat || 0) > 0) parts.push(`攻+${scaled.teamAtkFlat}`);
  if ((scaled.teamAp || 0) > 0) parts.push(`精通+${scaled.teamAp}`);
  if ((scaled.teamSheer || 0) > 0) parts.push(`贯穿+${scaled.teamSheer}`);
  if ((scaled.erFlat || 0) > 0) parts.push(`回能+${scaled.erFlat.toFixed(2)}/s`);
  if ((scaled.dazeBonus || 0) > 0) parts.push(`削韧+${(scaled.dazeBonus * 100).toFixed(1)}%`);
  const buEntries = Object.entries(scaled.elemBuildup || {})
    .filter(([, v]) => (Number(v) || 0) >= 0.08)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  if (buEntries.length > 0 && parts.length < 3) {
    const [eb, val] = buEntries[0];
    const elZh = ELEM_ZH_MAP[eb] || eb;
    parts.push(`${elZh}积蓄+${Math.round(Number(val) * 100)}%`);
  }
  if (parts.length < 3 && (scaled.chainMv || 0) >= 560) {
    parts.push(`连携${scaled.chainMv}%`);
  }
  if (parts.length === 0 && bb.desc) {
    return bb.desc.slice(0, 42);
  }
  return parts.slice(0, 3).join(" · ");
}

/**
 * Builds normalized CN/EN/JA + owner + ID search strings for a W-Engine.
 */
export function buildWeaponSearchMeta(
  w: WEngineDef,
  sigOwner?: AgentDef | null
): { name: string; search: string } {
  const zhName = w.n || "";
  const enName = translateText(zhName, "en");
  const jaName = translateText(zhName, "ja");
  const zhSpec = w.p || "";
  const enSpec = translateText(zhSpec, "en");
  const jaSpec = translateText(zhSpec, "ja");
  const subZh = SN_ZH[w.sn] || w.sn || "";

  const names = [zhName];
  if (enName && enName !== zhName) names.push(enName);
  if (jaName && jaName !== zhName) names.push(jaName);

  const ownerParts: string[] = [];
  if (sigOwner?.n) {
    ownerParts.push(sigOwner.n);
    const oEn = translateText(sigOwner.n, "en");
    const oJa = translateText(sigOwner.n, "ja");
    if (oEn && oEn !== sigOwner.n) ownerParts.push(oEn);
    if (oJa && oJa !== sigOwner.n) ownerParts.push(oJa);
  }

  const parts = [
    zhName,
    enName,
    jaName,
    w.id || "",
    w.r || "",
    zhSpec,
    enSpec,
    jaSpec,
    w.wt || "",
    subZh,
    w.sn || "",
    ...ownerParts,
    w.descR1 || ""
  ];

  return {
    name: names.join("|").toLowerCase(),
    search: parts.join(" ").toLowerCase()
  };
}

/**
 * Builds normalized CN/EN/JA + camp + element + ID search strings for a Bangboo.
 */
export function buildBangbooSearchMeta(b: BangbooDef): { name: string; search: string } {
  const zhName = b.id === "none" ? "不携带邦布" : b.n || "";
  const enName = translateText(zhName, "en");
  const jaName = translateText(zhName, "ja");
  const aliasEn = BANGBOO_EN_ALIASES[b.id] || "";
  const zhCamp = b.camp || "";
  const enCamp = zhCamp ? translateText(zhCamp, "en") : "";
  const zhElem = ELEM_ZH_MAP[b.elem] || b.elem || "";
  const enElem = b.elem || "";

  const names = [zhName];
  if (enName && enName !== zhName) names.push(enName);
  if (jaName && jaName !== zhName) names.push(jaName);
  if (aliasEn) names.push(aliasEn);

  const parts = [
    zhName,
    b.n || "",
    enName,
    jaName,
    aliasEn,
    b.id || "",
    b.id === "none" ? "none 无 清空 基准" : b.r || "",
    zhCamp,
    enCamp,
    zhElem,
    enElem,
    b.safeHeal ? "回血 治疗 生存 heal" : "",
    b.desc || ""
  ];

  return {
    name: names.join("|").toLowerCase(),
    search: parts.join(" ").toLowerCase()
  };
}

function attachGridKeyboardNav(
  searchInput: HTMLInputElement,
  grid: HTMLElement,
  cardSelector: string,
  getImeComposing: () => boolean,
  onPickCard: (card: HTMLButtonElement) => void,
  onClose: () => void
): (e: KeyboardEvent) => void {
  const getVisibleSortedCards = () => {
    const visible = Array.from(grid.querySelectorAll<HTMLButtonElement>(`${cardSelector}:not([hidden])`));
    visible.sort((a, b) => (Number(a.style.order) || 0) - (Number(b.style.order) || 0));
    return visible;
  };

  return (e: KeyboardEvent) => {
    if (getImeComposing() || e.isComposing) return;

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key === "Enter" && document.activeElement === searchInput) {
      const visible = getVisibleSortedCards();
      if (visible.length > 0) {
        e.preventDefault();
        onPickCard(visible[0]);
      }
      return;
    }

    const activeEl = document.activeElement as HTMLElement | null;
    const isCardFocused = Boolean(activeEl && activeEl.matches(cardSelector));

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const visible = getVisibleSortedCards();
      if (!visible.length) return;
      if (activeEl === searchInput && e.key === "ArrowDown") {
        e.preventDefault();
        visible[0].focus({ preventScroll: false });
        return;
      }
      if (isCardFocused) {
        const curIdx = visible.indexOf(activeEl as HTMLButtonElement);
        if (curIdx >= 0) {
          e.preventDefault();
          const nextIdx = e.key === "ArrowDown" ? Math.min(visible.length - 1, curIdx + 1) : curIdx - 1;
          if (nextIdx < 0) {
            searchInput.focus({ preventScroll: true });
          } else {
            visible[nextIdx].focus({ preventScroll: false });
          }
        }
      }
      return;
    }

    if (isCardFocused && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End")) {
      const visible = getVisibleSortedCards();
      if (!visible.length) return;
      const curIdx = visible.indexOf(activeEl as HTMLButtonElement);
      if (curIdx < 0) return;
      e.preventDefault();
      let nextIdx = curIdx;
      if (e.key === "ArrowRight") nextIdx = Math.min(visible.length - 1, curIdx + 1);
      else if (e.key === "ArrowLeft") nextIdx = Math.max(0, curIdx - 1);
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = visible.length - 1;
      visible[nextIdx].focus({ preventScroll: false });
    }
  };
}

/**
 * Opens the searchable visual W-Engine avatar/icon picker modal.
 */
export function openWeaponPickerModal(opts: WeaponPickerOptions): void {
  closeEquipmentPicker();

  const host = getOrCreateEquipmentPickerHost();
  host.dataset.eqpMode = "weapon";
  const prevFocus = opts.returnFocusEl ?? (document.activeElement as HTMLElement | null);
  const lang: LangCode = appStore.state.lang || "zh";

  const agent: AgentDef | null =
    opts.agent ?? (opts.agentId ? CHAR_MAP[opts.agentId] ?? null : null);
  const agentSpecialty: string | null =
    opts.specialty !== undefined
      ? opts.specialty && opts.specialty !== "ALL"
        ? opts.specialty
        : null
      : agent?.wt || null;
  const sigWid = agent?.sig || null;
  const currentWep = opts.currentWid ? SC_WEPS[opts.currentWid] ?? null : null;

  // Map every W-Engine ID to its signature owner (if any) for contextual tagging & search
  const sigOwnerByWid = new Map<string, AgentDef>();
  SC_CHARS.forEach((c) => {
    if (c.sig && !sigOwnerByWid.has(c.sig)) {
      sigOwnerByWid.set(c.sig, c);
    }
  });

  // Candidate order index for current agent (keeps recommended weapons near the top)
  const candOrder = new Map<string, number>();
  (agent?.cands || []).forEach((wid, idx) => {
    if (!candOrder.has(wid)) candOrder.set(wid, idx);
  });

  // Sort W-Engines: current agent sig -> same specialty -> rarity (S/A/B) -> cand priority -> higher base stat
  const sortedWeps = [...WEP_LIST].sort((a, b) => {
    const aSig = a.id === sigWid ? 0 : 1;
    const bSig = b.id === sigWid ? 0 : 1;
    if (aSig !== bSig) return aSig - bSig;

    if (agentSpecialty) {
      const aSame = a.wt === agentSpecialty ? 0 : 1;
      const bSame = b.wt === agentSpecialty ? 0 : 1;
      if (aSame !== bSame) return aSame - bSame;
    }

    const rDiff = (RARITY_ORDER[a.r] ?? 9) - (RARITY_ORDER[b.r] ?? 9);
    if (rDiff !== 0) return rDiff;

    const aCand = candOrder.has(a.id) ? candOrder.get(a.id)! : 9999;
    const bCand = candOrder.has(b.id) ? candOrder.get(b.id)! : 9999;
    if (aCand !== bCand) return aCand - bCand;

    const aBase = a.batk || a.bdef || 0;
    const bBase = b.batk || b.bdef || 0;
    if (bBase !== aBase) return bBase - aBase;

    return Number(b.id) - Number(a.id);
  });

  const isCurrentCross = Boolean(currentWep && agentSpecialty && currentWep.wt !== agentSpecialty);
  let showCross = Boolean(!agentSpecialty || opts.allowCrossWep || isCurrentCross);
  let rarityFilter = "ALL";
  let specFilter = showCross ? "ALL" : agentSpecialty || "ALL";
  let query = "";
  let imeComposing = false;

  const defaultTitle = agent ? `选择音擎 · ${agent.n}` : "选择音擎";
  const defaultSub = agent
    ? `当前代理人特性：${agent.p}${opts.allowCrossWep ? " · 已开启跨职业特效测试" : " · 默认仅显示同职业适配音擎"}`
    : "按稀有度、职业或关键词快速检索音擎";

  host.innerHTML = `
    <div class="ws-dialog agent-picker-dialog eqp-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="eqpPickerTitle">
      <div class="agent-picker-head">
        <div>
          <h3 id="eqpPickerTitle">${escHtml(opts.title || defaultTitle)}</h3>
          <div class="muted agent-picker-sub">${escHtml(opts.subtitle ?? defaultSub)}</div>
        </div>
        <div class="row" style="gap:6px;">
          <button type="button" class="btn btn-xs" id="eqpPickerCloseBtn" aria-label="关闭">×</button>
        </div>
      </div>

      <div class="agent-picker-controls">
        <div class="agent-picker-search-wrap">
          <span class="agent-picker-search-ico" aria-hidden="true">⌕</span>
          <input type="text" id="eqpPickerSearchInput" aria-label="搜索音擎" placeholder="搜索音擎名称 / 英文名 / 专属代理人 / 副词条 / ID..." autocomplete="off" spellcheck="false">
          <button type="button" class="agent-picker-search-clear" id="eqpPickerSearchClear" hidden aria-label="清空搜索">×</button>
        </div>

        <div class="agent-picker-filter-row">
          <div class="pill-bar" role="group" aria-label="稀有度筛选">
            <button type="button" class="pill active" aria-pressed="true" data-eqp-rarity="ALL">全部</button>
            <button type="button" class="pill" aria-pressed="false" data-eqp-rarity="S" data-no-i18n>S</button>
            <button type="button" class="pill" aria-pressed="false" data-eqp-rarity="A" data-no-i18n>A</button>
            <button type="button" class="pill" aria-pressed="false" data-eqp-rarity="B" data-no-i18n>B</button>
            ${
              agentSpecialty
                ? `<button type="button" class="pill eqp-cross-toggle ${showCross ? "active" : ""}" aria-pressed="${showCross ? "true" : "false"}" id="eqpCrossToggle">显示跨职业</button>`
                : ""
            }
          </div>
        </div>

        <div class="agent-picker-filter-row">
          <div class="pill-bar" role="group" aria-label="职业筛选">
            <button type="button" class="pill ${specFilter === "ALL" ? "active" : ""}" aria-pressed="${specFilter === "ALL"}" data-eqp-spec="ALL">全职业</button>
            ${ALL_SPECIALTIES.map(
              (x) =>
                `<button type="button" class="pill ${specFilter === x.wt ? "active" : ""}" aria-pressed="${specFilter === x.wt}" data-eqp-spec="${escHtml(x.wt)}">${escHtml(x.zh)}</button>`
            ).join("")}
          </div>
        </div>
      </div>

      <div class="agent-picker-grid eqp-grid eqp-grid-weapon" id="eqpPickerGrid" role="listbox" aria-label="音擎列表">
        ${sortedWeps
          .map((w) => {
            const sigOwner = sigOwnerByWid.get(w.id) || null;
            const sm = buildWeaponSearchMeta(w, sigOwner);
            const isCurrent = opts.currentWid === w.id;
            const isSig = Boolean(sigWid && w.id === sigWid);
            const isCross = Boolean(agentSpecialty && w.wt !== agentSpecialty);
            const isMod = Boolean(customDB.weps[w.id]);
            const statSummary = formatWeaponStatSummary(w);
            const ownerNote = isSig
              ? `${agent!.n} 专属音擎`
              : sigOwner
                ? `${sigOwner.n} 专武`
                : w.isFreeS
                  ? "常驻 / 免费 S 级"
                  : "";

            return `
              <button type="button"
                      class="agent-pick-card eqp-card eqp-card-weapon ${isCurrent ? "is-current" : ""} ${isSig ? "is-sig" : ""} ${isCross ? "is-cross" : ""}"
                      role="option"
                      aria-selected="${isCurrent}"
                      title="${escHtml(w.descR1 || w.n)}"
                      data-eqp-id="${escHtml(w.id)}"
                      data-rarity="${escHtml(w.r)}"
                      data-spec="${escHtml(w.wt)}"
                      data-cross="${isCross ? "1" : "0"}"
                      data-name="${escHtml(sm.name)}"
                      data-search="${escHtml(sm.search)}">
                ${renderWeaponThumb(w.id, w.n, w.r, "wep-lg")}
                <div class="agent-pick-info eqp-info">
                  <div class="agent-pick-top eqp-top">
                    <span class="roster-rank rank-${escHtml(w.r)}" data-no-i18n>${escHtml(w.r)}</span>
                    <span class="agent-pick-name eqp-name">${escHtml(w.n)}</span>
                  </div>
                  <div class="agent-pick-meta eqp-meta">
                    <span>${escHtml(w.p)}</span>
                    <span class="eqp-sep" aria-hidden="true">·</span>
                    <span class="mono">${escHtml(statSummary)}</span>
                  </div>
                  ${ownerNote ? `<div class="eqp-summary">${escHtml(ownerNote)}</div>` : ""}
                </div>
                <div class="agent-pick-badges eqp-badges">
                  ${isSig ? `<span class="badge eqp-sig-tag">专武</span>` : ""}
                  ${isCurrent ? `<span class="badge b-ok">当前</span>` : ""}
                  ${isCross ? `<span class="badge b-warn eqp-cross-tag">跨职业</span>` : ""}
                  ${isMod ? `<span class="badge b-warn">改</span>` : ""}
                </div>
              </button>
            `;
          })
          .join("")}
        <div class="muted agent-picker-empty" id="eqpPickerEmpty" hidden>
          没有匹配的音擎，试试清空搜索词、切换稀有度或开启「显示跨职业」。
        </div>
      </div>

      <div class="agent-picker-foot">
        <span class="muted mono" id="eqpPickerCount">共 ${sortedWeps.length} / ${sortedWeps.length} 把</span>
        <span class="muted agent-picker-hint">回车选首个 · 方向键导航 · ESC 关闭</span>
      </div>
    </div>
  `;

  if (lang !== "zh") localizeDOM(host, lang);
  host.hidden = false;

  const dialog = host.querySelector<HTMLElement>(".eqp-picker-dialog")!;
  const grid = host.querySelector<HTMLElement>("#eqpPickerGrid")!;
  const searchInput = host.querySelector<HTMLInputElement>("#eqpPickerSearchInput")!;
  const searchClear = host.querySelector<HTMLButtonElement>("#eqpPickerSearchClear")!;
  const countEl = host.querySelector<HTMLElement>("#eqpPickerCount")!;
  const emptyEl = host.querySelector<HTMLElement>("#eqpPickerEmpty")!;
  const crossToggleBtn = host.querySelector<HTMLButtonElement>("#eqpCrossToggle");

  const syncSpecPills = () => {
    host.querySelectorAll<HTMLButtonElement>("[data-eqp-spec]").forEach((btn) => {
      const active = (btn.dataset.eqpSpec || "ALL") === specFilter;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (crossToggleBtn) {
      crossToggleBtn.classList.toggle("active", showCross);
      crossToggleBtn.setAttribute("aria-pressed", showCross ? "true" : "false");
    }
  };

  const applyFilter = () => {
    const q = query.trim().toLowerCase();
    searchClear.hidden = q.length === 0;
    const cards = Array.from(grid.querySelectorAll<HTMLButtonElement>(".eqp-card"));
    let shown = 0;
    cards.forEach((el, idx) => {
      const rarityOk = rarityFilter === "ALL" || el.dataset.rarity === rarityFilter;
      const specOk = specFilter === "ALL" || el.dataset.spec === specFilter;
      const crossOk = showCross || el.dataset.cross !== "1";
      let rank = -1;
      if (rarityOk && specOk && crossOk) {
        if (!q) {
          rank = 0;
        } else {
          const names = (el.dataset.name || "").split("|").filter(Boolean);
          const hay = el.dataset.search || "";
          if (names.some((n) => n.startsWith(q))) rank = 0;
          else if (names.some((n) => n.includes(q))) rank = 1;
          else if (hay.includes(q)) rank = 2;
        }
      }
      const match = rank >= 0;
      el.hidden = !match;
      el.style.order = match ? String(rank * 1000 + idx) : "";
      if (match) shown += 1;
    });
    countEl.textContent = `共 ${shown} / ${sortedWeps.length} 把`;
    if (lang !== "zh") localizeDOM(countEl, lang);
    emptyEl.hidden = shown > 0;
  };
  syncSpecPills();
  applyFilter();

  const releaseInert = pushAppFrameInert();
  let pressedOnHost = false;

  const onHostPointerDown = (ev: PointerEvent) => {
    pressedOnHost = ev.target === host;
  };
  const onHostClick = (ev: MouseEvent) => {
    if (pressedOnHost && ev.target === host) {
      closeEquipmentPicker();
    }
    pressedOnHost = false;
  };

  const cleanup = (restore = true) => {
    untrap();
    releaseInert();
    document.removeEventListener("keydown", onKeyDown, true);
    host.removeEventListener("pointerdown", onHostPointerDown);
    host.removeEventListener("click", onHostClick);
    host.hidden = true;
    delete host.dataset.eqpMode;
    host.replaceChildren();
    if (restore) restoreFocusSafe(prevFocus);
  };

  const pickWid = (wid: string) => {
    activeCleanup = null;
    cleanup(false);
    opts.onSelect(wid);
    if (!document.activeElement || document.activeElement === document.body) {
      restoreFocusSafe(prevFocus);
    }
  };

  const onKeyDown = attachGridKeyboardNav(
    searchInput,
    grid,
    ".eqp-card",
    () => imeComposing,
    (card) => {
      const wid = card.dataset.eqpId;
      if (wid) pickWid(wid);
    },
    () => closeEquipmentPicker()
  );

  searchInput.addEventListener("compositionstart", () => {
    imeComposing = true;
  });
  searchInput.addEventListener("compositionend", (e: Event) => {
    imeComposing = false;
    query = (e.target as HTMLInputElement).value;
    applyFilter();
  });
  searchInput.addEventListener("input", (e: Event) => {
    const inputEvt = e as InputEvent;
    query = (e.target as HTMLInputElement).value;
    if (imeComposing || inputEvt.isComposing) return;
    applyFilter();
  });
  searchClear.addEventListener("click", () => {
    query = "";
    searchInput.value = "";
    applyFilter();
    searchInput.focus({ preventScroll: true });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-eqp-rarity]").forEach((btn) => {
    btn.addEventListener("click", () => {
      rarityFilter = btn.dataset.eqpRarity || "ALL";
      host.querySelectorAll<HTMLButtonElement>("[data-eqp-rarity]").forEach((x) => {
        const active = x === btn;
        x.classList.toggle("active", active);
        x.setAttribute("aria-pressed", active ? "true" : "false");
      });
      applyFilter();
    });
  });

  crossToggleBtn?.addEventListener("click", () => {
    showCross = !showCross;
    if (showCross) {
      if (agentSpecialty && specFilter === agentSpecialty) {
        specFilter = "ALL";
      }
    } else if (agentSpecialty) {
      specFilter = agentSpecialty;
    }
    syncSpecPills();
    applyFilter();
  });

  host.querySelectorAll<HTMLButtonElement>("[data-eqp-spec]").forEach((btn) => {
    btn.addEventListener("click", () => {
      specFilter = btn.dataset.eqpSpec || "ALL";
      if (agentSpecialty) {
        showCross = specFilter !== agentSpecialty;
      }
      syncSpecPills();
      applyFilter();
    });
  });

  grid.addEventListener("click", (ev) => {
    const card = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>(".eqp-card");
    if (!card) return;
    const wid = card.dataset.eqpId;
    if (wid) pickWid(wid);
  });

  host.querySelector("#eqpPickerCloseBtn")?.addEventListener("click", () => closeEquipmentPicker());
  host.addEventListener("pointerdown", onHostPointerDown);
  host.addEventListener("click", onHostClick);

  const untrap = attachFocusTrap(dialog);
  document.addEventListener("keydown", onKeyDown, true);
  activeCleanup = () => cleanup(true);

  focusFirstIn(dialog, "#eqpPickerSearchInput");
}

/**
 * Opens the searchable visual Bangboo avatar picker modal.
 */
export function openBangbooPickerModal(opts: BangbooPickerOptions): void {
  closeEquipmentPicker();

  const host = getOrCreateEquipmentPickerHost();
  host.dataset.eqpMode = "bangboo";
  const prevFocus = opts.returnFocusEl ?? (document.activeElement as HTMLElement | null);
  const lang: LangCode = appStore.state.lang || "zh";

  const allowNone = opts.allowNone !== false;
  const currentBid = opts.currentBid ?? appStore.state.env.bangbooId ?? "none";

  // Derive active squad elements & camps for contextual "适配" badges & sorting
  const squadElems = new Set<string>(opts.squadElems || []);
  const squadCamps = new Set<string>(opts.squadCamps || []);
  if (!opts.squadElems && !opts.squadCamps) {
    (appStore.state.slots || []).forEach((s) => {
      const c = s?.cid ? CHAR_MAP[s.cid] : null;
      if (c?.eb) squadElems.add(c.eb);
      if (c?.camp) squadCamps.add(c.camp);
    });
  }

  const noneEntry = BANGBOOS.find((b) => b.id === "none") || {
    id: "none",
    n: "不携带邦布 (纯3人基准)",
    r: "-" as const,
    elem: "Physical",
    camp: "通用",
    dazeBonus: 0,
    teamDmg: 0,
    teamAtkFlat: 0,
    teamAp: 0,
    teamSheer: 0,
    erFlat: 0,
    elemBuildup: {},
    chainMv: 0,
    desc: "不计入4号位邦布增益与失衡/异常积蓄辅助，用于纯三人面板纸面对比"
  };

  const realBangboos = BANGBOOS.filter((b) => b.id !== "none");

  const isSquadMatch = (b: BangbooDef): { campMatch: boolean; elemMatch: boolean } => {
    const campMatch = Boolean(b.camp && squadCamps.has(b.camp));
    const elemMatch = Object.entries(b.elemBuildup || {}).some(
      ([eb, val]) => squadElems.has(eb) && Number(val) >= 0.12
    );
    return { campMatch, elemMatch };
  };

  const originalIdx = new Map<string, number>(realBangboos.map((b, i) => [b.id, i]));
  const sortedBangboos = [...realBangboos].sort((a, b) => {
    const rDiff = (RARITY_ORDER[a.r] ?? 9) - (RARITY_ORDER[b.r] ?? 9);
    if (rDiff !== 0) return rDiff;
    const am = isSquadMatch(a);
    const bm = isSquadMatch(b);
    const aScore = (am.campMatch ? 2 : 0) + (am.elemMatch ? 1 : 0);
    const bScore = (bm.campMatch ? 2 : 0) + (bm.elemMatch ? 1 : 0);
    if (bScore !== aScore) return bScore - aScore;
    return (originalIdx.get(a.id) ?? 0) - (originalIdx.get(b.id) ?? 0);
  });

  // Collect distinct faction camps (excluding "通用*" which are grouped under GENERIC)
  const factionCamps: string[] = [];
  const seenCamps = new Set<string>();
  // Put current squad camps first in the faction dropdown
  squadCamps.forEach((camp) => {
    if (realBangboos.some((b) => b.camp === camp) && !seenCamps.has(camp)) {
      seenCamps.add(camp);
      factionCamps.push(camp);
    }
  });
  realBangboos.forEach((b) => {
    if (b.camp && !b.camp.startsWith("通用") && !seenCamps.has(b.camp)) {
      seenCamps.add(b.camp);
      factionCamps.push(b.camp);
    }
  });

  let rarityFilter = "ALL";
  let elemFilter = "ALL";
  let campFilter = "ALL";
  let query = "";
  let imeComposing = false;

  const totalCount = realBangboos.length + (allowNone ? 1 : 0);
  const noneSearch = buildBangbooSearchMeta(noneEntry);

  const renderNoneCard = () => {
    if (!allowNone) return "";
    const isCurrent = currentBid === "none";
    return `
      <button type="button"
              class="agent-pick-card eqp-card eqp-card-bangboo eqp-none-card ${isCurrent ? "is-current" : ""}"
              role="option"
              aria-selected="${isCurrent}"
              title="${escHtml(noneEntry.desc)}"
              data-eqp-id="none"
              data-rarity="NONE"
              data-elem="NONE"
              data-camp="通用"
              data-camp-group="GENERIC"
              data-name="${escHtml(noneSearch.name)}"
              data-search="${escHtml(noneSearch.search)}">
        ${renderBangbooAvatar("none", "不携带邦布", "-", "", "bb-lg")}
        <div class="agent-pick-info eqp-info">
          <div class="agent-pick-top eqp-top">
            <span class="roster-rank rank-none" data-no-i18n>-</span>
            <span class="agent-pick-name eqp-name">不携带邦布</span>
          </div>
          <div class="agent-pick-meta eqp-meta">
            <span>纯 3 人基准 · 通用</span>
          </div>
          <div class="eqp-summary">不计入 4 号位邦布增益、异常积蓄与连携直伤</div>
        </div>
        <div class="agent-pick-badges eqp-badges">
          ${isCurrent ? `<span class="badge b-ok">当前</span>` : ""}
        </div>
      </button>
    `;
  };

  host.innerHTML = `
    <div class="ws-dialog agent-picker-dialog eqp-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="eqpPickerTitle">
      <div class="agent-picker-head">
        <div>
          <h3 id="eqpPickerTitle">${escHtml(opts.title || "选择 4 号位邦布")}</h3>
          <div class="muted agent-picker-sub">${escHtml(opts.subtitle || "按稀有度、属性或阵营挑选邦布，自动标注当前队伍适配项")}</div>
        </div>
        <div class="row" style="gap:6px;">
          <button type="button" class="btn btn-xs" id="eqpPickerCloseBtn" aria-label="关闭">×</button>
        </div>
      </div>

      <div class="agent-picker-controls">
        <div class="agent-picker-search-wrap">
          <span class="agent-picker-search-ico" aria-hidden="true">⌕</span>
          <input type="text" id="eqpPickerSearchInput" aria-label="搜索邦布" placeholder="搜索邦布名称 / 英文名 / 阵营 / 属性 / 增益关键词..." autocomplete="off" spellcheck="false">
          <button type="button" class="agent-picker-search-clear" id="eqpPickerSearchClear" hidden aria-label="清空搜索">×</button>
        </div>

        <div class="agent-picker-filter-row eqp-filter-split">
          <div class="pill-bar" role="group" aria-label="稀有度筛选">
            <button type="button" class="pill active" aria-pressed="true" data-eqp-rarity="ALL">全部</button>
            <button type="button" class="pill" aria-pressed="false" data-eqp-rarity="S" data-no-i18n>S</button>
            <button type="button" class="pill" aria-pressed="false" data-eqp-rarity="A" data-no-i18n>A</button>
          </div>
          <select id="eqpCampSelect" class="eqp-camp-select" aria-label="阵营筛选">
            <option value="ALL">全阵营</option>
            <option value="GENERIC">通用 / 属性通用</option>
            <option value="FACTION">仅阵营专配</option>
            <optgroup label="具体阵营">
              ${factionCamps
                .map((camp) => `<option value="${escHtml(camp)}">${escHtml(camp)}</option>`)
                .join("")}
            </optgroup>
          </select>
        </div>

        <div class="agent-picker-filter-row">
          <div class="pill-bar" role="group" aria-label="属性筛选">
            <button type="button" class="pill active" aria-pressed="true" data-eqp-elem="ALL">全属性</button>
            ${ALL_ELEMENTS.map(
              (x) =>
                `<button type="button" class="pill" aria-pressed="false" data-eqp-elem="${escHtml(x.eb)}">${escHtml(x.zh)}</button>`
            ).join("")}
          </div>
        </div>
      </div>

      <div class="agent-picker-grid eqp-grid eqp-grid-bangboo" id="eqpPickerGrid" role="listbox" aria-label="邦布列表">
        ${renderNoneCard()}
        ${sortedBangboos
          .map((b) => {
            const sm = buildBangbooSearchMeta(b);
            const isCurrent = currentBid === b.id;
            const { campMatch, elemMatch } = isSquadMatch(b);
            const isRec = campMatch || elemMatch;
            const isMod = Boolean(customDB.bangboos[b.id]);
            const elemZh = ELEM_ZH_MAP[b.elem] || b.elem;
            const campGroup = b.camp?.startsWith("通用") ? "GENERIC" : "FACTION";
            const previewStar = isCurrent && opts.currentStar ? opts.currentStar : getDefaultBangbooStar(b);
            const effSummary = formatBangbooEffectSummary(b, previewStar);

            return `
              <button type="button"
                      class="agent-pick-card eqp-card eqp-card-bangboo ${isCurrent ? "is-current" : ""} ${isRec ? "is-recommended" : ""}"
                      role="option"
                      aria-selected="${isCurrent}"
                      title="${escHtml(b.desc || b.n)}"
                      data-eqp-id="${escHtml(b.id)}"
                      data-rarity="${escHtml(b.r)}"
                      data-elem="${escHtml(b.elem)}"
                      data-camp="${escHtml(b.camp || "")}"
                      data-camp-group="${campGroup}"
                      data-name="${escHtml(sm.name)}"
                      data-search="${escHtml(sm.search)}">
                ${renderBangbooAvatar(b.id, b.n, b.r, b.elem, "bb-lg")}
                <div class="agent-pick-info eqp-info">
                  <div class="agent-pick-top eqp-top">
                    <span class="roster-rank rank-${escHtml(b.r)}" data-no-i18n>${escHtml(b.r)}</span>
                    <span class="agent-pick-name eqp-name">${escHtml(b.n)}</span>
                  </div>
                  <div class="agent-pick-meta eqp-meta">
                    <span class="elem-dot elem-${escHtml(b.elem)}"></span>
                    <span>${escHtml(elemZh)} · ${escHtml(b.camp)}</span>
                  </div>
                  ${effSummary ? `<div class="eqp-summary">${escHtml(effSummary)}</div>` : ""}
                </div>
                <div class="agent-pick-badges eqp-badges">
                  ${isCurrent ? `<span class="badge b-ok">当前</span>` : isRec ? `<span class="badge b-info eqp-rec-tag">适配</span>` : ""}
                  ${b.safeHeal ? `<span class="badge b-ok eqp-heal-tag">回血</span>` : ""}
                  ${isMod ? `<span class="badge b-warn">改</span>` : ""}
                </div>
              </button>
            `;
          })
          .join("")}
        <div class="muted agent-picker-empty" id="eqpPickerEmpty" hidden>
          没有匹配的邦布，试试清空搜索词或切换稀有度 / 属性 / 阵营筛选。
        </div>
      </div>

      <div class="agent-picker-foot">
        <span class="muted mono" id="eqpPickerCount">共 ${totalCount} / ${totalCount} 只</span>
        <span class="muted agent-picker-hint">回车选首个 · 方向键导航 · ESC 关闭</span>
      </div>
    </div>
  `;

  if (lang !== "zh") localizeDOM(host, lang);
  host.hidden = false;

  const dialog = host.querySelector<HTMLElement>(".eqp-picker-dialog")!;
  const grid = host.querySelector<HTMLElement>("#eqpPickerGrid")!;
  const searchInput = host.querySelector<HTMLInputElement>("#eqpPickerSearchInput")!;
  const searchClear = host.querySelector<HTMLButtonElement>("#eqpPickerSearchClear")!;
  const campSelect = host.querySelector<HTMLSelectElement>("#eqpCampSelect")!;
  const countEl = host.querySelector<HTMLElement>("#eqpPickerCount")!;
  const emptyEl = host.querySelector<HTMLElement>("#eqpPickerEmpty")!;

  const applyFilter = () => {
    const q = query.trim().toLowerCase();
    searchClear.hidden = q.length === 0;
    const cards = Array.from(grid.querySelectorAll<HTMLButtonElement>(".eqp-card"));
    let shown = 0;
    cards.forEach((el, idx) => {
      const isNoneCard = el.dataset.eqpId === "none";
      let filtersOk: boolean;
      if (isNoneCard) {
        filtersOk = rarityFilter === "ALL" && elemFilter === "ALL" && (campFilter === "ALL" || campFilter === "GENERIC");
      } else {
        const rarityOk = rarityFilter === "ALL" || el.dataset.rarity === rarityFilter;
        const elemOk = elemFilter === "ALL" || el.dataset.elem === elemFilter;
        const campOk =
          campFilter === "ALL" ||
          (campFilter === "GENERIC" && el.dataset.campGroup === "GENERIC") ||
          (campFilter === "FACTION" && el.dataset.campGroup === "FACTION") ||
          el.dataset.camp === campFilter;
        filtersOk = rarityOk && elemOk && campOk;
      }

      let rank = -1;
      if (filtersOk) {
        if (!q) {
          rank = 0;
        } else {
          const names = (el.dataset.name || "").split("|").filter(Boolean);
          const hay = el.dataset.search || "";
          if (names.some((n) => n.startsWith(q))) rank = 0;
          else if (names.some((n) => n.includes(q))) rank = 1;
          else if (hay.includes(q)) rank = 2;
        }
      }
      const match = rank >= 0;
      el.hidden = !match;
      el.style.order = match ? String(rank * 1000 + idx) : "";
      if (match) shown += 1;
    });
    countEl.textContent = `共 ${shown} / ${totalCount} 只`;
    if (lang !== "zh") localizeDOM(countEl, lang);
    emptyEl.hidden = shown > 0;
  };
  applyFilter();

  const releaseInert = pushAppFrameInert();
  let pressedOnHost = false;

  const onHostPointerDown = (ev: PointerEvent) => {
    pressedOnHost = ev.target === host;
  };
  const onHostClick = (ev: MouseEvent) => {
    if (pressedOnHost && ev.target === host) {
      closeEquipmentPicker();
    }
    pressedOnHost = false;
  };

  const cleanup = (restore = true) => {
    untrap();
    releaseInert();
    document.removeEventListener("keydown", onKeyDown, true);
    host.removeEventListener("pointerdown", onHostPointerDown);
    host.removeEventListener("click", onHostClick);
    host.hidden = true;
    delete host.dataset.eqpMode;
    host.replaceChildren();
    if (restore) restoreFocusSafe(prevFocus);
  };

  const pickBid = (bid: string) => {
    activeCleanup = null;
    cleanup(false);
    opts.onSelect(bid);
    if (!document.activeElement || document.activeElement === document.body) {
      restoreFocusSafe(prevFocus);
    }
  };

  const onKeyDown = attachGridKeyboardNav(
    searchInput,
    grid,
    ".eqp-card",
    () => imeComposing,
    (card) => {
      const bid = card.dataset.eqpId;
      if (bid) pickBid(bid);
    },
    () => closeEquipmentPicker()
  );

  searchInput.addEventListener("compositionstart", () => {
    imeComposing = true;
  });
  searchInput.addEventListener("compositionend", (e: Event) => {
    imeComposing = false;
    query = (e.target as HTMLInputElement).value;
    applyFilter();
  });
  searchInput.addEventListener("input", (e: Event) => {
    const inputEvt = e as InputEvent;
    query = (e.target as HTMLInputElement).value;
    if (imeComposing || inputEvt.isComposing) return;
    applyFilter();
  });
  searchClear.addEventListener("click", () => {
    query = "";
    searchInput.value = "";
    applyFilter();
    searchInput.focus({ preventScroll: true });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-eqp-rarity]").forEach((btn) => {
    btn.addEventListener("click", () => {
      rarityFilter = btn.dataset.eqpRarity || "ALL";
      host.querySelectorAll<HTMLButtonElement>("[data-eqp-rarity]").forEach((x) => {
        const active = x === btn;
        x.classList.toggle("active", active);
        x.setAttribute("aria-pressed", active ? "true" : "false");
      });
      applyFilter();
    });
  });

  campSelect.addEventListener("change", () => {
    campFilter = campSelect.value || "ALL";
    applyFilter();
  });

  host.querySelectorAll<HTMLButtonElement>("[data-eqp-elem]").forEach((btn) => {
    btn.addEventListener("click", () => {
      elemFilter = btn.dataset.eqpElem || "ALL";
      host.querySelectorAll<HTMLButtonElement>("[data-eqp-elem]").forEach((x) => {
        const active = x === btn;
        x.classList.toggle("active", active);
        x.setAttribute("aria-pressed", active ? "true" : "false");
      });
      applyFilter();
    });
  });

  grid.addEventListener("click", (ev) => {
    const card = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>(".eqp-card");
    if (!card) return;
    const bid = card.dataset.eqpId;
    if (bid) pickBid(bid);
  });

  host.querySelector("#eqpPickerCloseBtn")?.addEventListener("click", () => closeEquipmentPicker());
  host.addEventListener("pointerdown", onHostPointerDown);
  host.addEventListener("click", onHostClick);

  const untrap = attachFocusTrap(dialog);
  document.addEventListener("keydown", onKeyDown, true);
  activeCleanup = () => cleanup(true);

  focusFirstIn(dialog, "#eqpPickerSearchInput");
}
