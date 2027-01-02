// ============================================================================
// Reusable Searchable Avatar Agent Picker Modal (IME-Safe, Accessible, Fast)
// ============================================================================

import { SC_CHARS, customDB } from "../data/store";
import { renderAgentAvatar } from "../data/enkaAssets";
import { ALL_ELEMENTS, ALL_SPECIALTIES, escHtml } from "../engine/constants";
import { enkaVault } from "../enka/client";
import { type LangCode, localizeDOM, translateText } from "../i18n";
import { appStore } from "./appState";
import { attachFocusTrap, focusFirstIn, pushAppFrameInert, restoreFocusSafe } from "./studioDialog";

export interface AgentPickerOptions {
  title: string;
  subtitle?: string;
  currentCid?: string | null;
  slotIndex?: number;
  allowClear?: boolean;
  clearLabel?: string;
  returnFocusEl?: HTMLElement | null;
  onSelect: (cid: string | null) => void;
}

const MODAL_ID = "studioAgentPickerModal";

let activeCleanup: (() => void) | null = null;

export function isAgentPickerOpen(): boolean {
  return activeCleanup !== null;
}

export function buildAgentSearchMeta(c: any): { name: string; search: string } {
  const zhName = c.n || "";
  const zhCamp = c.camp || "";
  const zhSpec = c.p || "";
  const zhElem = c.e || "";
  const enName = translateText(zhName, "en");
  const jaName = translateText(zhName, "ja");
  const enCamp = zhCamp ? translateText(zhCamp, "en") : "";
  const enSpec = translateText(zhSpec, "en");
  const enElem = translateText(zhElem, "en");

  const names = [zhName];
  if (enName && enName !== zhName) names.push(enName);
  if (jaName && jaName !== zhName) names.push(jaName);

  const parts = [
    zhName,
    enName,
    jaName,
    zhCamp,
    enCamp,
    zhSpec,
    enSpec,
    zhElem,
    enElem,
    c.eb || "",
    c.wt || "",
    c.r || "",
    c.id || ""
  ];

  return {
    name: names.join("|").toLowerCase(),
    search: parts.join(" ").toLowerCase()
  };
}

function getOrCreatePickerHost(): HTMLElement {
  let host = document.getElementById(MODAL_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = MODAL_ID;
    host.className = "ws-modal agent-picker-modal";
    host.hidden = true;
    document.body.appendChild(host);
  }
  return host;
}

export function closeAgentPickerModal(): void {
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }
}

export function openAgentPickerModal(opts: AgentPickerOptions): void {
  closeAgentPickerModal();

  const host = getOrCreatePickerHost();
  const prevFocus = opts.returnFocusEl ?? (document.activeElement as HTMLElement | null);
  const lang: LangCode = appStore.state.lang || "zh";

  const slotIdxByCid = new Map<string, number>();
  (appStore.state.slots || []).forEach((s, idx) => {
    if (s?.cid) slotIdxByCid.set(s.cid, idx);
  });

  const vaultAgents = enkaVault.agents || {};
  const vaultCount = Object.keys(vaultAgents).length;

  let roleFilter = "ALL";
  let elemFilter = "ALL";
  let vaultOnly = false;
  let query = "";
  let imeComposing = false;

  host.innerHTML = `
    <div class="ws-dialog agent-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="agentPickerTitle">
      <div class="agent-picker-head">
        <div>
          <h3 id="agentPickerTitle">${escHtml(opts.title)}</h3>
          ${opts.subtitle ? `<div class="muted agent-picker-sub">${escHtml(opts.subtitle)}</div>` : ""}
        </div>
        <div class="row" style="gap:6px;">
          ${
            opts.allowClear
              ? `<button type="button" class="btn btn-xs btn-danger" id="agentPickerClearBtn">${escHtml(opts.clearLabel || "清空此槽位")}</button>`
              : ""
          }
          <button type="button" class="btn btn-xs" id="agentPickerCloseBtn" aria-label="关闭">×</button>
        </div>
      </div>

      <div class="agent-picker-controls">
        <div class="agent-picker-search-wrap">
          <span class="agent-picker-search-ico" aria-hidden="true">⌕</span>
          <input type="text" id="agentPickerSearchInput" placeholder="搜索角色姓名 / 英文名 / 阵营 / 职业 / 属性..." autocomplete="off" spellcheck="false">
          <button type="button" class="agent-picker-search-clear" id="agentPickerSearchClear" hidden aria-label="清空搜索">×</button>
        </div>
        <div class="agent-picker-filter-row">
          <div class="pill-bar" role="group" aria-label="职业筛选">
            <button type="button" class="pill ${roleFilter === "ALL" ? "active" : ""}" aria-pressed="${roleFilter === "ALL"}" data-ap-role="ALL">全职业</button>
            ${ALL_SPECIALTIES.map(
              (x) => `<button type="button" class="pill ${roleFilter === x.wt ? "active" : ""}" aria-pressed="${roleFilter === x.wt}" data-ap-role="${escHtml(x.wt)}">${escHtml(x.zh)}</button>`
            ).join("")}
          </div>
        </div>
        <div class="agent-picker-filter-row">
          <div class="pill-bar" role="group" aria-label="属性筛选">
            <button type="button" class="pill ${elemFilter === "ALL" ? "active" : ""}" aria-pressed="${elemFilter === "ALL"}" data-ap-elem="ALL">全属性</button>
            ${ALL_ELEMENTS.map(
              (x) => `<button type="button" class="pill ${elemFilter === x.eb ? "active" : ""}" aria-pressed="${elemFilter === x.eb}" data-ap-elem="${escHtml(x.eb)}">${escHtml(x.zh)}</button>`
            ).join("")}
            ${
              vaultCount > 0
                ? `<button type="button" class="pill" aria-pressed="false" id="agentPickerVaultToggle">仅看展柜实盘 (${vaultCount})</button>`
                : ""
            }
          </div>
        </div>
      </div>

      <div class="agent-picker-grid" id="agentPickerGrid" role="listbox" aria-label="代理人列表">
        ${SC_CHARS.map((c) => {
          const sm = buildAgentSearchMeta(c);
          const isCurrent = opts.currentCid === c.id;
          const inSlotIdx = slotIdxByCid.get(c.id);
          const inOtherSlot = inSlotIdx !== undefined && inSlotIdx !== opts.slotIndex;
          const hasVault = Boolean(vaultAgents[c.id]);
          const isMod = Boolean(customDB.chars[c.id]);
          return `
            <button type="button"
                    class="agent-pick-card ${isCurrent ? "is-current" : ""} ${inOtherSlot ? "is-in-team" : ""}"
                    role="option"
                    aria-selected="${isCurrent}"
                    data-ap-cid="${escHtml(c.id)}"
                    data-role="${escHtml(c.wt)}"
                    data-elem="${escHtml(c.eb)}"
                    data-vault="${hasVault ? "1" : "0"}"
                    data-name="${escHtml(sm.name)}"
                    data-search="${escHtml(sm.search)}">
              ${renderAgentAvatar(c.id, c.n, c.eb, "av-md")}
              <div class="agent-pick-info">
                <div class="agent-pick-top">
                  <span class="roster-rank rank-${c.r}" data-no-i18n>${c.r}</span>
                  <span class="agent-pick-name">${escHtml(c.n)}</span>
                </div>
                <div class="agent-pick-meta">
                  <span class="elem-dot elem-${escHtml(c.eb)}"></span>
                  <span>${escHtml(c.e)} · ${escHtml(c.p)}</span>
                </div>
              </div>
              <div class="agent-pick-badges">
                ${isCurrent ? `<span class="badge b-ok">当前</span>` : inOtherSlot ? `<span class="badge b-info">${(inSlotIdx as number) + 1}号位</span>` : ""}
                ${hasVault ? `<span class="badge b-ok">实盘</span>` : ""}
                ${isMod ? `<span class="badge b-warn">改</span>` : ""}
              </div>
            </button>
          `;
        }).join("")}
        <div class="muted agent-picker-empty" id="agentPickerEmpty" hidden>
          没有匹配的代理人，试试清空搜索词或切换职业/属性筛选。
        </div>
      </div>

      <div class="agent-picker-foot">
        <span class="muted mono" id="agentPickerCount">共 ${SC_CHARS.length} / ${SC_CHARS.length} 名</span>
        <span class="muted agent-picker-hint">回车选首个 · ESC 关闭</span>
      </div>
    </div>
  `;

  if (lang !== "zh") localizeDOM(host, lang);
  host.hidden = false;

  const dialog = host.querySelector<HTMLElement>(".agent-picker-dialog")!;
  const grid = host.querySelector<HTMLElement>("#agentPickerGrid")!;
  const searchInput = host.querySelector<HTMLInputElement>("#agentPickerSearchInput")!;
  const searchClear = host.querySelector<HTMLButtonElement>("#agentPickerSearchClear")!;
  const countEl = host.querySelector<HTMLElement>("#agentPickerCount")!;
  const emptyEl = host.querySelector<HTMLElement>("#agentPickerEmpty")!;
  const vaultToggleBtn = host.querySelector<HTMLButtonElement>("#agentPickerVaultToggle");

  const applyFilter = () => {
    const q = query.trim().toLowerCase();
    searchClear.hidden = q.length === 0;
    const cards = Array.from(grid.querySelectorAll<HTMLButtonElement>(".agent-pick-card"));
    let shown = 0;
    cards.forEach((el, idx) => {
      const roleOk = roleFilter === "ALL" || el.dataset.role === roleFilter;
      const elemOk = elemFilter === "ALL" || el.dataset.elem === elemFilter;
      const vaultOk = !vaultOnly || el.dataset.vault === "1";
      let rank = -1;
      if (roleOk && elemOk && vaultOk) {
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
    countEl.textContent = `共 ${shown} / ${SC_CHARS.length} 名`;
    if (lang !== "zh") localizeDOM(countEl, lang);
    emptyEl.hidden = shown > 0;
  };
  applyFilter();

  const releaseInert = pushAppFrameInert();

  const cleanup = (restore = true) => {
    untrap();
    releaseInert();
    document.removeEventListener("keydown", onKeyDown, true);
    host.hidden = true;
    host.replaceChildren();
    if (restore) restoreFocusSafe(prevFocus);
  };

  const pickCid = (cid: string | null) => {
    activeCleanup = null;
    cleanup(false);
    opts.onSelect(cid);
  };

  const getVisibleSortedCards = () => {
    const visible = Array.from(grid.querySelectorAll<HTMLButtonElement>(".agent-pick-card:not([hidden])"));
    visible.sort((a, b) => (Number(a.style.order) || 0) - (Number(b.style.order) || 0));
    return visible;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !imeComposing && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      closeAgentPickerModal();
      return;
    }
    if (e.key === "Enter" && document.activeElement === searchInput && !imeComposing && !e.isComposing) {
      const visible = getVisibleSortedCards();
      if (visible.length > 0) {
        e.preventDefault();
        pickCid(visible[0].dataset.apCid || null);
      }
      return;
    }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !imeComposing && !e.isComposing) {
      const visible = getVisibleSortedCards();
      if (!visible.length) return;
      if (document.activeElement === searchInput && e.key === "ArrowDown") {
        e.preventDefault();
        visible[0].focus({ preventScroll: false });
        return;
      }
      const curIdx = visible.indexOf(document.activeElement as HTMLButtonElement);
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
  };

  searchInput.addEventListener("compositionstart", () => {
    imeComposing = true;
  });
  searchInput.addEventListener("compositionend", (e: any) => {
    imeComposing = false;
    query = e.target.value;
    applyFilter();
  });
  searchInput.addEventListener("input", (e: any) => {
    query = e.target.value;
    if (imeComposing || e.isComposing) return;
    applyFilter();
  });
  searchClear.addEventListener("click", () => {
    query = "";
    searchInput.value = "";
    applyFilter();
    searchInput.focus({ preventScroll: true });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-ap-role]").forEach((btn) => {
    btn.addEventListener("click", () => {
      roleFilter = btn.dataset.apRole || "ALL";
      host.querySelectorAll<HTMLButtonElement>("[data-ap-role]").forEach((x) => {
        const active = x === btn;
        x.classList.toggle("active", active);
        x.setAttribute("aria-pressed", active ? "true" : "false");
      });
      applyFilter();
    });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-ap-elem]").forEach((btn) => {
    btn.addEventListener("click", () => {
      elemFilter = btn.dataset.apElem || "ALL";
      host.querySelectorAll<HTMLButtonElement>("[data-ap-elem]").forEach((x) => {
        const active = x === btn;
        x.classList.toggle("active", active);
        x.setAttribute("aria-pressed", active ? "true" : "false");
      });
      applyFilter();
    });
  });

  vaultToggleBtn?.addEventListener("click", () => {
    vaultOnly = !vaultOnly;
    vaultToggleBtn.classList.toggle("active", vaultOnly);
    vaultToggleBtn.setAttribute("aria-pressed", vaultOnly ? "true" : "false");
    applyFilter();
  });

  grid.addEventListener("click", (ev) => {
    const card = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>(".agent-pick-card");
    if (!card) return;
    pickCid(card.dataset.apCid || null);
  });

  host.querySelector("#agentPickerCloseBtn")?.addEventListener("click", () => closeAgentPickerModal());
  host.querySelector("#agentPickerClearBtn")?.addEventListener("click", () => pickCid(null));
  host.addEventListener("click", (ev) => {
    if (ev.target === host) closeAgentPickerModal();
  });

  const untrap = attachFocusTrap(dialog);
  document.addEventListener("keydown", onKeyDown, true);
  activeCleanup = () => cleanup(true);

  focusFirstIn(dialog, "#agentPickerSearchInput");
}
