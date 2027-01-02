import { type LangCode, copyI18nNodeMeta, localizeDOM } from "../i18n";

let activeGuardSeq = 0;
let guardDepth = 0;
let userScrollListenerAttached = false;

function ensureUserScrollListeners(): void {
  if (userScrollListenerAttached || typeof window === "undefined") return;
  userScrollListenerAttached = true;
  const cancel = () => {
    activeGuardSeq++;
  };
  window.addEventListener("wheel", cancel, { passive: true });
  window.addEventListener("touchstart", cancel, { passive: true });
  window.addEventListener("touchmove", cancel, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) {
      cancel();
    }
  });
}

/**
 * Yield to the main thread using `scheduler.yield()` when available, falling back
 * to `setTimeout(..., 0)` so heavy multi-card UI work stays under the 50ms INP budget.
 */
export function yieldToMain(): Promise<void> {
  if (
    typeof globalThis !== "undefined" &&
    "scheduler" in globalThis &&
    typeof (globalThis as any).scheduler?.yield === "function"
  ) {
    return (globalThis as any).scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Cancel any pending post-render scroll restoration.
 * Call immediately before an intentional programmatic scroll (e.g. scrollIntoView).
 */
export function cancelPendingScrollGuard(): void {
  activeGuardSeq++;
}

export interface PreserveScrollOptions {
  /** Element whose viewport top coordinate should stay pinned across the DOM update. */
  anchorEl?: HTMLElement | null;
  /** Fallback CSS selector to re-find the anchor if its DOM node was replaced. */
  anchorSelector?: string;
  /** Additional containers whose heights are temporarily locked during innerHTML swaps. */
  lockEls?: Array<HTMLElement | null | undefined>;
}

/**
 * Run a synchronous DOM update while preventing scroll jumping (especially iOS/iPadOS
 * Safari WebKit UIScrollView clamping during innerHTML teardown or above-the-fold reflows).
 */
const FOCUS_DATA_ATTRS = [
  "data-slot-adv",
  "data-slot-pct",
  "data-slot-str",
  "data-slot-bool",
  "data-slot-weight",
  "data-slot-csh",
  "data-slot-csh-on",
  "data-slot-extra",
  "data-slot-rolls",
  "data-slot-subk",
  "data-slot-submode",
  "data-slot-bm",
  "data-slot-mpip",
  "data-slot-refpip",
  "data-slot-sheet-toggle",
  "data-slot-char-open",
  "data-slot-wep-4star",
  "data-slot-opt-wep",
  "data-slot-discauto",
  "data-panel-f",
  "data-piece-sub",
  "data-piece-set",
  "data-piece-main",
  "data-piece-tab",
  "data-elem-res",
  "data-slot-d4",
  "data-slot-d5",
  "data-slot-d6",
  "data-slot-fourpc",
  "data-slot-twopc",
  "data-slot-wep",
  "data-bb-star",
  "data-studio-tab",
  "data-compact-metric",
  "data-set-metric",
  "data-eval-tab",
  "data-eval-slot",
  "data-diag-slot",
  "data-dil-slot",
  "data-dil-env-tab",
  "data-eg-tab",
  "data-ptab",
  "data-pcat",
  "data-quick-preset",
  "data-swap-preset"
];

interface SavedFocusInfo {
  el: HTMLElement;
  selector: string | null;
  selStart: number | null;
  selEnd: number | null;
}

function captureActiveFocus(): SavedFocusInfo | null {
  if (typeof document === "undefined") return null;
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body || active === document.documentElement) return null;
  const tag = active.tagName;
  const role = active.getAttribute("role");
  const isInteractive =
    tag === "INPUT" ||
    tag === "SELECT" ||
    tag === "TEXTAREA" ||
    tag === "BUTTON" ||
    tag === "SUMMARY" ||
    tag === "A" ||
    role === "tab" ||
    role === "button";
  if (!isInteractive) return null;

  let selector: string | null = null;
  if (active.id) {
    selector = `#${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(active.id) : active.id}`;
  } else {
    for (const attr of FOCUS_DATA_ATTRS) {
      const val = active.getAttribute(attr);
      if (val !== null) {
        const safeVal = val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
        selector = `${tag.toLowerCase()}[${attr}="${safeVal}"]`;
        break;
      }
    }
    if (!selector && tag === "SUMMARY") {
      const det = active.closest("details");
      if (det?.id) {
        selector = `#${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(det.id) : det.id} > summary`;
      } else if (det?.hasAttribute("data-slot-tune")) {
        selector = `details[data-slot-tune="${det.getAttribute("data-slot-tune")}"] > summary`;
      } else if (det?.hasAttribute("data-slot-adv-drawer")) {
        selector = `details[data-slot-adv-drawer="${det.getAttribute("data-slot-adv-drawer")}"] > summary`;
      }
    }
  }

  let selStart: number | null = null;
  let selEnd: number | null = null;
  if (tag === "INPUT" || tag === "TEXTAREA") {
    try {
      selStart = (active as HTMLInputElement).selectionStart;
      selEnd = (active as HTMLInputElement).selectionEnd;
    } catch {
      // number/range inputs throw on selectionStart in some browsers
    }
  }
  return { el: active, selector, selStart, selEnd };
}

function restoreCapturedFocus(saved: SavedFocusInfo | null): void {
  if (!saved || typeof document === "undefined") return;
  const cur = document.activeElement;
  // Only restore if focus was dropped to body/html or removed from DOM
  if (cur && cur !== document.body && cur !== document.documentElement && cur.isConnected) return;
  const target =
    (saved.el.isConnected ? saved.el : null) ||
    (saved.selector ? document.querySelector<HTMLElement>(saved.selector) : null);
  if (!target || target.hasAttribute("disabled")) return;
  try {
    target.focus({ preventScroll: true });
    if (
      saved.selStart !== null &&
      saved.selEnd !== null &&
      (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
    ) {
      try {
        (target as HTMLInputElement).setSelectionRange(saved.selStart, saved.selEnd);
      } catch {
        // Ignore on number/range inputs
      }
    }
  } catch {
    // Ignore focus errors
  }
}

export function runWithPreservedScroll(fn: () => void, options: PreserveScrollOptions = {}): void {
  if (typeof window === "undefined" || typeof document === "undefined" || guardDepth > 0) {
    fn();
    return;
  }
  ensureUserScrollListeners();

  const savedFocus = captureActiveFocus();
  const savedScrollX = window.scrollX;
  const savedScrollY = window.scrollY;
  const initialAnchor =
    (options.anchorEl && options.anchorEl.isConnected ? options.anchorEl : null) ||
    (options.anchorSelector ? document.querySelector<HTMLElement>(options.anchorSelector) : null);

  // Fast-path: at top of page with no explicit anchor element — no scroll clamping can occur,
  // so skip expensive getBoundingClientRect/getComputedStyle reads and forced layout flushes.
  const needsScrollGuard = savedScrollY > 0 || savedScrollX > 0 || !!initialAnchor || !!options.anchorSelector;
  if (!needsScrollGuard) {
    guardDepth++;
    try {
      fn();
    } finally {
      guardDepth--;
      restoreCapturedFocus(savedFocus);
    }
    return;
  }

  const initialAnchorTop = initialAnchor ? initialAnchor.getBoundingClientRect().top : null;

  const locked: Array<{ el: HTMLElement; prevMinH: string }> = [];
  const lock = (el: HTMLElement | null | undefined) => {
    if (!el || !el.isConnected || locked.some((x) => x.el === el)) return;
    const h = el.getBoundingClientRect().height;
    if (h > 0) {
      locked.push({ el, prevMinH: el.style.minHeight });
      el.style.minHeight = `${Math.ceil(h)}px`;
    }
  };

  if (options.lockEls) {
    for (const el of options.lockEls) lock(el);
  }
  const appShell = document.querySelector<HTMLElement>(".app-shell");
  lock(appShell);

  const docEl = document.documentElement;
  const prevDocMinH = docEl.style.minHeight;
  if (savedScrollY > 0) {
    const docH = docEl.scrollHeight;
    if (docH > window.innerHeight) {
      docEl.style.minHeight = `${docH}px`;
    }
  }

  const restoreNow = () => {
    const targetAnchor =
      (initialAnchor && initialAnchor.isConnected ? initialAnchor : null) ||
      (options.anchorSelector ? document.querySelector<HTMLElement>(options.anchorSelector) : null);

    if (targetAnchor && initialAnchorTop !== null) {
      const delta = targetAnchor.getBoundingClientRect().top - initialAnchorTop;
      if (Math.abs(delta) > 0.5) {
        window.scrollTo(savedScrollX, Math.max(0, Math.round(window.scrollY + delta)));
        return;
      }
    }
    if (Math.abs(window.scrollY - savedScrollY) > 0.5 || Math.abs(window.scrollX - savedScrollX) > 0.5) {
      window.scrollTo(savedScrollX, savedScrollY);
    }
  };

  guardDepth++;
  try {
    fn();
  } finally {
    guardDepth--;
    restoreCapturedFocus(savedFocus);

    // Defer unlock + scroll reconciliation to next animation frame to avoid forcing
    // synchronous style+layout recalculation inside the click/input handler.
    const mySeq = ++activeGuardSeq;
    const finishUnlock = () => {
      for (const item of locked) {
        item.el.style.minHeight = item.prevMinH;
      }
      if (mySeq === activeGuardSeq) {
        restoreNow();
      }
      docEl.style.minHeight = prevDocMinH;
    };

    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(finishUnlock);
    } else {
      finishUnlock();
    }
  }
}

// ============================================================================
// Lightweight, Namespace-Safe In-Place DOM Morpher
// ============================================================================
// Preserves DOM node identity across frequent re-renders so inputs, selects,
// sliders, <details>, portrait <img> elements, and focused controls never lose
// state, flicker, or drop keyboard focus.

function getNodeMorphKey(node: Node): string | null {
  if (node.nodeType !== 1) return null;
  const el = node as Element;
  const mk = el.getAttribute("data-morph-key");
  if (mk) return `k:${mk}`;
  if (el.id) return `id:${el.id}`;
  return null;
}

function canMorphNodes(a: Node, b: Node): boolean {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType === 1) {
    const ea = a as Element;
    const eb = b as Element;
    if (ea.tagName !== eb.tagName || ea.namespaceURI !== eb.namespaceURI) return false;
    const ka = getNodeMorphKey(ea);
    const kb = getNodeMorphKey(eb);
    if (ka || kb) return ka === kb;
    return true;
  }
  return a.nodeType === 3 || a.nodeType === 8;
}

function syncElementAttributes(fromEl: Element, toEl: Element, forceActiveValue: boolean): void {
  const isImg = fromEl.tagName === "IMG";
  const isActive = typeof document !== "undefined" && document.activeElement === fromEl;
  const isTextLikeInput =
    fromEl.tagName === "TEXTAREA" ||
    (fromEl.tagName === "INPUT" &&
      !["checkbox", "radio", "button", "submit", "reset"].includes(
        ((fromEl as HTMLInputElement).type || "text").toLowerCase()
      ));

  // Detect if an <img> already fell back to data-alt-src for the exact same primary URL
  const imgPrimaryBefore = isImg ? (fromEl as HTMLElement).dataset.primarySrc || fromEl.getAttribute("src") : null;
  const imgNextSrc = isImg ? toEl.getAttribute("src") : null;
  const imgAlreadyFellBack =
    isImg &&
    imgPrimaryBefore !== null &&
    imgNextSrc === imgPrimaryBefore &&
    !fromEl.hasAttribute("data-alt-src") &&
    (fromEl.classList.contains("is-bust") || fromEl.classList.contains("is-full"));

  if (isImg && imgNextSrc && !(fromEl as HTMLElement).dataset.primarySrc) {
    (fromEl as HTMLElement).dataset.primarySrc = imgNextSrc;
  }

  // Remove attributes that no longer exist on target
  const fromAttrs = fromEl.attributes;
  for (let i = fromAttrs.length - 1; i >= 0; i--) {
    const name = fromAttrs[i].name;
    if (name === "data-primary-src") continue;
    if (isImg && imgAlreadyFellBack && (name === "src" || name === "class" || name === "data-alt-src")) {
      continue;
    }
    if (!toEl.hasAttribute(name)) {
      fromEl.removeAttribute(name);
    }
  }

  // Add or update attributes from target
  const toAttrs = toEl.attributes;
  for (let i = 0; i < toAttrs.length; i++) {
    const { name, value } = toAttrs[i];
    if (isImg && imgAlreadyFellBack && (name === "src" || name === "data-alt-src" || name === "class")) {
      continue;
    }
    if (isImg && name === "src" && imgNextSrc !== imgPrimaryBefore) {
      (fromEl as HTMLElement).dataset.primarySrc = value;
    }
    if (name === "value" && isActive && isTextLikeInput && !forceActiveValue) {
      continue;
    }
    if (fromEl.getAttribute(name) !== value) {
      fromEl.setAttribute(name, value);
    }
  }

  // Sync live DOM properties that diverge from attributes
  if (fromEl.tagName === "INPUT") {
    const fi = fromEl as HTMLInputElement;
    const ti = toEl as HTMLInputElement;
    const type = (ti.type || "text").toLowerCase();
    if (type === "checkbox" || type === "radio") {
      const nextChecked = ti.hasAttribute("checked");
      if (fi.checked !== nextChecked) fi.checked = nextChecked;
    } else if (!isActive || forceActiveValue) {
      const nextVal = ti.getAttribute("value") ?? "";
      if (fi.value !== nextVal) fi.value = nextVal;
    }
  } else if (fromEl.tagName === "TEXTAREA") {
    const ft = fromEl as HTMLTextAreaElement;
    const tt = toEl as HTMLTextAreaElement;
    if (!isActive || forceActiveValue) {
      const nextVal = tt.value;
      if (ft.value !== nextVal) ft.value = nextVal;
    }
  } else if (fromEl.tagName === "OPTION") {
    const fo = fromEl as HTMLOptionElement;
    const nextSel = toEl.hasAttribute("selected");
    if (fo.selected !== nextSel) fo.selected = nextSel;
  } else if (fromEl.tagName === "DETAILS") {
    const fd = fromEl as HTMLDetailsElement;
    const nextOpen = toEl.hasAttribute("open");
    if (fd.open !== nextOpen) fd.open = nextOpen;
  }

  copyI18nNodeMeta(toEl, fromEl);
}

function morphChildNodes(fromParent: Node, toParent: Node, forceActiveValue: boolean): void {
  // Index keyed children in `fromParent` for O(1) lookup
  const keyedFrom = new Map<string, Node>();
  for (let n = fromParent.firstChild; n; n = n.nextSibling) {
    const k = getNodeMorphKey(n);
    if (k) keyedFrom.set(k, n);
  }

  let curFrom: Node | null = fromParent.firstChild;
  let curTo: Node | null = toParent.firstChild;

  while (curTo) {
    const nextTo = curTo.nextSibling;
    const toKey = getNodeMorphKey(curTo);
    let matched: Node | null = null;

    if (curFrom && curFrom.parentNode !== fromParent) {
      curFrom = null;
    }

    if (toKey && keyedFrom.has(toKey)) {
      const candidate = keyedFrom.get(toKey)!;
      if (candidate.parentNode === fromParent && canMorphNodes(candidate, curTo)) {
        matched = candidate;
        keyedFrom.delete(toKey);
      }
    } else if (curFrom && canMorphNodes(curFrom, curTo)) {
      matched = curFrom;
    }

    if (matched) {
      if (matched !== curFrom) {
        const refNode = curFrom && curFrom.parentNode === fromParent ? curFrom : null;
        fromParent.insertBefore(matched, refNode);
      } else {
        curFrom = curFrom.nextSibling;
      }

      if (matched.nodeType === 3 || matched.nodeType === 8) {
        if (matched.nodeValue !== curTo.nodeValue) {
          matched.nodeValue = curTo.nodeValue;
        }
        copyI18nNodeMeta(curTo, matched);
      } else if (matched.nodeType === 1) {
        const fromEl = matched as Element;
        const toEl = curTo as Element;
        // Replace SVG subtrees wholesale if outerHTML differs (cheap & avoids SVG DOM quirks)
        if (fromEl.namespaceURI === "http://www.w3.org/2000/svg") {
          if (fromEl.outerHTML !== toEl.outerHTML && fromEl.parentNode === fromParent) {
            const replacement = curTo;
            fromParent.replaceChild(replacement, fromEl);
          }
        } else {
          syncElementAttributes(fromEl, toEl, forceActiveValue);
          if (fromEl.tagName !== "TEXTAREA") {
            morphChildNodes(fromEl, toEl, forceActiveValue);
          }
          if (fromEl.tagName === "SELECT") {
            const selOpt = toEl.querySelector("option[selected]") as HTMLOptionElement | null;
            const desiredVal = selOpt ? selOpt.value : (toEl as HTMLSelectElement).value;
            if ((fromEl as HTMLSelectElement).value !== desiredVal) {
              (fromEl as HTMLSelectElement).value = desiredVal;
            }
          }
        }
      }
    } else {
      // Insert new node directly from off-DOM template fragment (preserving its i18n cache metadata!)
      const refNode = curFrom && curFrom.parentNode === fromParent ? curFrom : null;
      fromParent.insertBefore(curTo, refNode);
    }

    curTo = nextTo;
  }

  // Remove any leftover trailing nodes in `fromParent` (guarded against synchronous blur/change re-entrancy)
  while (curFrom) {
    const nextFrom = curFrom.nextSibling;
    if (curFrom.parentNode === fromParent) {
      fromParent.removeChild(curFrom);
    }
    curFrom = nextFrom;
  }
}

export interface MorphHtmlOptions {
  lang?: LangCode;
  forceActiveValue?: boolean;
}

const activeMorphRoots = new WeakSet<HTMLElement>();
const deferredMorphQueue = new WeakMap<HTMLElement, { html: string; opts: MorphHtmlOptions }>();

/**
 * Morphs `target`'s children in-place to match `nextHtml`.
 * When `lang !== "zh"`, translates the off-DOM template fragment BEFORE diffing so
 * unchanged strings perform 0 live DOM mutations and retain Chinese source metadata.
 * Re-entrant morph calls on the same target (e.g., triggered synchronously from a blur/change
 * handler when a detached node loses focus) are safely coalesced and applied right after
 * the outer pass finishes.
 */
export function morphContainerHtml(
  target: HTMLElement,
  nextHtml: string,
  opts: MorphHtmlOptions = {}
): void {
  if (typeof document === "undefined") {
    target.innerHTML = nextHtml;
    return;
  }
  if (activeMorphRoots.has(target)) {
    deferredMorphQueue.set(target, { html: nextHtml, opts });
    return;
  }

  let curHtml = nextHtml;
  let curOpts = opts;
  activeMorphRoots.add(target);
  try {
    let passes = 0;
    while (passes < 3) {
      passes++;
      const tpl = document.createElement("template");
      tpl.innerHTML = curHtml;
      const lang = curOpts.lang || "zh";
      if (lang !== "zh") {
        localizeDOM(tpl.content, lang);
      }
      if (!target.firstChild) {
        target.replaceChildren(tpl.content);
      } else {
        morphChildNodes(target, tpl.content, Boolean(curOpts.forceActiveValue));
      }
      const queued = deferredMorphQueue.get(target);
      if (!queued) break;
      deferredMorphQueue.delete(target);
      curHtml = queued.html;
      curOpts = queued.opts;
    }
  } finally {
    deferredMorphQueue.delete(target);
    activeMorphRoots.delete(target);
  }
}

/**
 * Guarantees at least one paint frame commits before resuming progressive hydration work
 * (unlike bare `scheduler.yield()`, which may resume before the browser paints).
 */
export function yieldAfterPaint(): Promise<void> {
  if (typeof requestAnimationFrame === "function") {
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    });
  }
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

