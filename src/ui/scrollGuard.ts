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
  "data-slot-sub",
  "data-panel-f",
  "data-piece-sub",
  "data-piece-set",
  "data-piece-main",
  "data-elem-res",
  "data-slot-d4",
  "data-slot-d5",
  "data-slot-d6",
  "data-slot-fourpc",
  "data-slot-twopc",
  "data-slot-wep"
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
  if (tag !== "INPUT" && tag !== "SELECT" && tag !== "TEXTAREA") return null;

  let selector: string | null = null;
  if (active.id) {
    selector = `#${CSS.escape ? CSS.escape(active.id) : active.id}`;
  } else {
    for (const attr of FOCUS_DATA_ATTRS) {
      const val = active.getAttribute(attr);
      if (val !== null) {
        const safeVal = val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
        selector = `${tag.toLowerCase()}[${attr}="${safeVal}"]`;
        break;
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
        // Ignore on number inputs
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
