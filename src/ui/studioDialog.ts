// ============================================================================
// Accessible Studio Dialogs (Confirm / Prompt), Modal Focus Trap & Safe Clamp
// ============================================================================

import { escHtml } from "../engine/constants";
import { localizeDOM, translateText } from "../i18n";
import { appStore } from "./appState";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ClampResult {
  value: number;
  clamped: boolean;
  invalid: boolean;
}

/**
 * Parse a numeric input value safely, clamping into [min, max] and never returning NaN/Infinity.
 */
export function clampNum(
  raw: unknown,
  min: number,
  max: number,
  fallback: number,
  integer = false
): ClampResult {
  const str = typeof raw === "string" ? raw.trim() : String(raw ?? "").trim();
  if (!str) {
    return { value: fallback, clamped: true, invalid: true };
  }
  const parsed = Number(str);
  if (!Number.isFinite(parsed)) {
    return { value: fallback, clamped: true, invalid: true };
  }
  const rounded = integer ? Math.round(parsed) : parsed;
  if (rounded < min) {
    return { value: min, clamped: true, invalid: false };
  }
  if (rounded > max) {
    return { value: max, clamped: true, invalid: false };
  }
  return { value: rounded, clamped: false, invalid: false };
}

/**
 * Attach a Tab focus trap to a dialog container. Returns a cleanup function.
 */
export function attachFocusTrap(container: HTMLElement): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const focusables = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => el.offsetParent !== null && !el.closest("[hidden]")
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey) {
      if (!active || active === first || !container.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (!active || active === last || !container.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  container.addEventListener("keydown", onKeyDown);
  return () => container.removeEventListener("keydown", onKeyDown);
}

/**
 * Move focus to the first suitable focusable element inside a modal/drawer.
 */
export function focusFirstIn(container: HTMLElement, preferredSelector?: string): void {
  const preferred = preferredSelector ? container.querySelector<HTMLElement>(preferredSelector) : null;
  if (preferred && !preferred.hasAttribute("disabled")) {
    preferred.focus({ preventScroll: true });
    return;
  }
  const first = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).find(
    (el) => el.offsetParent !== null && !el.closest("[hidden]")
  );
  if (first) {
    first.focus({ preventScroll: true });
  } else {
    container.setAttribute("tabindex", "-1");
    container.focus({ preventScroll: true });
  }
}

export function restoreFocusSafe(el: HTMLElement | null | undefined): void {
  if (el && el.isConnected && typeof el.focus === "function") {
    try {
      el.focus({ preventScroll: true });
    } catch {
      // Ignore focus errors on detached/hidden elements
    }
  }
}

let appFrameInertDepth = 0;

/**
 * Reference-counted inert guard for `#appFrame` while modal dialogs are open,
 * ensuring background controls are unreachable by keyboard or assistive tech.
 */
export function pushAppFrameInert(): () => void {
  if (typeof document === "undefined") return () => {};
  let released = false;
  appFrameInertDepth++;
  const frame = document.getElementById("appFrame") as (HTMLElement & { inert?: boolean }) | null;
  if (frame && "inert" in frame) {
    frame.inert = true;
  }
  return () => {
    if (released) return;
    released = true;
    appFrameInertDepth = Math.max(0, appFrameInertDepth - 1);
    if (appFrameInertDepth === 0) {
      const f = document.getElementById("appFrame") as (HTMLElement & { inert?: boolean }) | null;
      if (f && "inert" in f) {
        f.inert = false;
      }
    }
  };
}

let politeAnnounceTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Centralized screen-reader live region announcer (debounced by default so rapid
 * slider drags or filter edits don't spam assistive technology).
 */
export function announceStatus(
  zhMsg: string,
  opts: { assertive?: boolean; debounceMs?: number } = {}
): void {
  if (typeof document === "undefined" || !zhMsg) return;
  const lang = appStore.state.lang || "zh";
  const text = lang === "zh" ? zhMsg : translateText(zhMsg, lang);
  const assertive = Boolean(opts.assertive);
  const id = assertive ? "studioAlertAnnouncer" : "studioLiveAnnouncer";

  let region = document.getElementById(id);
  if (!region) {
    region = document.createElement("div");
    region.id = id;
    region.className = "visually-hidden";
    region.setAttribute("role", assertive ? "alert" : "status");
    region.setAttribute("aria-live", assertive ? "assertive" : "polite");
    region.setAttribute("aria-atomic", "true");
    document.body.appendChild(region);
  }

  const commit = () => {
    if (!region) return;
    // Clear then set on next tick so repeated identical announcements still fire
    if (region.textContent === text) {
      region.textContent = "";
      setTimeout(() => {
        if (region) region.textContent = text;
      }, 25);
    } else {
      region.textContent = text;
    }
  };

  if (assertive || opts.debounceMs === 0) {
    commit();
    return;
  }
  if (politeAnnounceTimer !== null) clearTimeout(politeAnnounceTimer);
  politeAnnounceTimer = setTimeout(() => {
    politeAnnounceTimer = null;
    commit();
  }, opts.debounceMs ?? 280);
}

/**
 * Attach WAI-ARIA ArrowLeft / ArrowRight / Home / End keyboard navigation to a
 * `[role="tablist"]` container (idempotent).
 */
export function bindTablistKeyboard(tablistEl: HTMLElement | null): void {
  if (!tablistEl || tablistEl.dataset.tablistKbBound === "1") return;
  tablistEl.dataset.tablistKbBound = "1";
  tablistEl.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    const tabs = Array.from(
      tablistEl.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled]):not([hidden])')
    ).filter((el) => el.offsetParent !== null);
    if (tabs.length < 2) return;
    const curIdx = tabs.indexOf(document.activeElement as HTMLElement);
    if (curIdx < 0) return;

    let nextIdx = curIdx;
    if (e.key === "ArrowRight") nextIdx = (curIdx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") nextIdx = (curIdx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = tabs.length - 1;

    e.preventDefault();
    const target = tabs[nextIdx];
    target.focus({ preventScroll: true });
    target.click();
  });
}

function getOrCreateDialogHost(): HTMLElement {
  let host = document.getElementById("studioDialogModal");
  if (!host) {
    host = document.createElement("div");
    host.id = "studioDialogModal";
    host.className = "ws-modal studio-confirm-modal";
    host.hidden = true;
    document.body.appendChild(host);
  }
  return host;
}

export function isStudioDialogOpen(): boolean {
  const host = document.getElementById("studioDialogModal");
  return Boolean(host && !host.hidden);
}

export interface StudioConfirmOptions {
  title: string;
  message: string;
  details?: string;
  detailsHtml?: string;
  confirmLabel?: string;
  secondaryLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export type StudioConfirmResult = "confirm" | "secondary" | "cancel";

/**
 * Styled, keyboard-accessible confirmation dialog (replaces native confirm()).
 */
export function showStudioConfirm(opts: StudioConfirmOptions): Promise<StudioConfirmResult> {
  if (typeof document === "undefined") {
    return Promise.resolve("confirm");
  }
  const host = getOrCreateDialogHost();
  const prevFocused = document.activeElement as HTMLElement | null;
  const lang = appStore.state.lang || "zh";

  const confirmLabel = opts.confirmLabel || "确认";
  const cancelLabel = opts.cancelLabel || "取消";

  return new Promise((resolve) => {
    let settled = false;
    let detachTrap: (() => void) | null = null;
    const releaseInert = pushAppFrameInert();

    const finish = (res: StudioConfirmResult) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onEsc, true);
      if (detachTrap) detachTrap();
      releaseInert();
      host.hidden = true;
      host.replaceChildren();
      restoreFocusSafe(prevFocused);
      resolve(res);
    };

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish("cancel");
      }
    };

    host.innerHTML = `
      <div class="ws-backdrop" data-dlg-cancel="1"></div>
      <div class="ws-dialog studio-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="studioConfirmTitle">
        <div class="ws-head">
          <strong id="studioConfirmTitle" style="font-size:15px;">${escHtml(opts.title)}</strong>
          <button type="button" class="btn btn-sm" data-dlg-cancel="1" aria-label="关闭对话框">×</button>
        </div>
        <div class="studio-confirm-body">
          <p class="studio-confirm-msg">${escHtml(opts.message)}</p>
          ${opts.detailsHtml ? `<div class="studio-confirm-details">${opts.detailsHtml}</div>` : opts.details ? `<div class="studio-confirm-details">${escHtml(opts.details)}</div>` : ""}
        </div>
        <div class="studio-confirm-foot">
          <button type="button" class="btn btn-sm" data-dlg-cancel="1">${escHtml(cancelLabel)}</button>
          <div class="row" style="gap:8px;">
            ${
              opts.secondaryLabel
                ? `<button type="button" class="btn btn-sm btn-tonal" id="studioConfirmSecBtn">${escHtml(opts.secondaryLabel)}</button>`
                : ""
            }
            <button type="button" class="btn btn-sm ${opts.danger ? "btn-danger" : "btn-primary"}" id="studioConfirmOkBtn">${escHtml(confirmLabel)}</button>
          </div>
        </div>
      </div>
    `;

    host.hidden = false;
    if (lang !== "zh") {
      localizeDOM(host, lang);
    }

    host.querySelectorAll<HTMLElement>("[data-dlg-cancel]").forEach((el) => {
      el.addEventListener("click", () => finish("cancel"));
    });
    host.querySelector("#studioConfirmSecBtn")?.addEventListener("click", () => finish("secondary"));
    host.querySelector("#studioConfirmOkBtn")?.addEventListener("click", () => finish("confirm"));

    const dialogEl = host.querySelector<HTMLElement>(".studio-confirm-dialog");
    if (dialogEl) {
      detachTrap = attachFocusTrap(dialogEl);
      focusFirstIn(dialogEl, opts.danger ? "[data-dlg-cancel]:not(.ws-backdrop)" : "#studioConfirmOkBtn");
    }
    document.addEventListener("keydown", onEsc, true);
  });
}

export interface StudioPromptOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  readOnly?: boolean;
}

/**
 * Styled, keyboard-accessible prompt dialog (replaces native window.prompt()).
 */
export function showStudioPrompt(opts: StudioPromptOptions): Promise<string | null> {
  if (typeof document === "undefined") {
    return Promise.resolve(opts.defaultValue ?? null);
  }
  const host = getOrCreateDialogHost();
  const prevFocused = document.activeElement as HTMLElement | null;
  const lang = appStore.state.lang || "zh";

  const confirmLabel = opts.confirmLabel || "确认";
  const cancelLabel = opts.cancelLabel || "取消";

  return new Promise((resolve) => {
    let settled = false;
    let detachTrap: (() => void) | null = null;
    const releaseInert = pushAppFrameInert();

    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onEsc, true);
      if (detachTrap) detachTrap();
      releaseInert();
      host.hidden = true;
      host.replaceChildren();
      restoreFocusSafe(prevFocused);
      resolve(val);
    };

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };

    host.innerHTML = `
      <div class="ws-backdrop" data-dlg-cancel="1"></div>
      <div class="ws-dialog studio-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="studioPromptTitle">
        <div class="ws-head">
          <strong id="studioPromptTitle" style="font-size:15px;">${escHtml(opts.title)}</strong>
          <button type="button" class="btn btn-sm" data-dlg-cancel="1" aria-label="关闭对话框">×</button>
        </div>
        <div class="studio-confirm-body">
          ${opts.message ? `<p class="studio-confirm-msg">${escHtml(opts.message)}</p>` : ""}
          <input type="text" id="studioPromptInput" class="studio-prompt-input" value="${escHtml(opts.defaultValue || "")}" placeholder="${escHtml(opts.placeholder || "")}" ${opts.readOnly ? "readonly" : ""}>
        </div>
        <div class="studio-confirm-foot">
          <button type="button" class="btn btn-sm" data-dlg-cancel="1">${escHtml(cancelLabel)}</button>
          <button type="button" class="btn btn-sm btn-primary" id="studioPromptOkBtn">${escHtml(confirmLabel)}</button>
        </div>
      </div>
    `;

    host.hidden = false;
    if (lang !== "zh") {
      localizeDOM(host, lang);
    }

    const inputEl = host.querySelector<HTMLInputElement>("#studioPromptInput");
    host.querySelectorAll<HTMLElement>("[data-dlg-cancel]").forEach((el) => {
      el.addEventListener("click", () => finish(null));
    });
    host.querySelector("#studioPromptOkBtn")?.addEventListener("click", () => {
      finish(inputEl ? inputEl.value : "");
    });
    inputEl?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        finish(inputEl.value);
      }
    });

    const dialogEl = host.querySelector<HTMLElement>(".studio-confirm-dialog");
    if (dialogEl) {
      detachTrap = attachFocusTrap(dialogEl);
    }
    if (inputEl) {
      inputEl.focus({ preventScroll: true });
      inputEl.select();
    }
    document.addEventListener("keydown", onEsc, true);
  });
}

export function tMsg(zhText: string): string {
  return translateText(zhText, appStore.state.lang || "zh");
}
