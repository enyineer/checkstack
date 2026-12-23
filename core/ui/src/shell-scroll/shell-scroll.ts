/**
 * The ONE place that knows which element scrolls the app shell.
 *
 * - At `lg` (1024px) and up the shell is a fixed-height frame (fixed sidebar,
 *   top bar) and the page scrolls inside `<main data-shell-scroll>`
 *   (`overflow-y: auto`); the document never scrolls.
 * - Below `lg` the shell is `min-h-dvh`, `<main>` does not scroll, and the
 *   DOCUMENT scrolls (mobile browsers only collapse their toolbars, support
 *   tap-status-bar-to-top, pull-to-refresh and reliable scroll restoration for
 *   the document). The top bar is `position: sticky`, and the CSS variable
 *   `--shell-top-offset` is the pinned bar's bottom edge (0 at lg+). From md
 *   the sidebar is sticky beside the page.
 *
 * The decision is read from the live CSS (the computed `overflow-y` of the
 * marked `<main>`), never from a duplicated breakpoint, so the CSS stays the
 * single source of truth. Components MUST route every "scroll the page /
 * measure the page / where is the scrollport" question through this module;
 * `scripts/shell-scroll.guard.test.ts` fails when one reaches for `<main>`,
 * `document.scrollingElement` or `window.scrollTo` directly.
 */

/** Marks the element that scrolls the page at lg+ (the shell's `<main>`). */
export const SHELL_SCROLL_ATTR = "data-shell-scroll";
/** Marks the shell top bar (sticky below lg). */
export const SHELL_TOPBAR_ATTR = "data-shell-topbar";
/** Id of the shell's `<main>` (target of the "Skip to content" link). */
export const SHELL_MAIN_ID = "main-content";
/** Marks a page that fills the viewport and scrolls inside (see `PageLayout fillHeight`). */
export const SHELL_FILL_HEIGHT_ATTR = "data-fill-height";
/** Marks a bar pinned to the bottom of the page (see `useShellBottomBar`). */
export const SHELL_BOTTOM_BAR_ATTR = "data-shell-bottom-bar";
/** CSS variable with the height a pinned bottom bar covers; unset without one. */
export const SHELL_BOTTOM_OFFSET_VAR = "--shell-bottom-offset";
/** The lg breakpoint: at this width and up `<main>` scrolls, below it the document does. */
export const SHELL_DESKTOP_QUERY = "(min-width: 1024px)";
/**
 * Tailwind class for a sticky element inside the page that must pin BELOW the
 * shell's sticky top bar on mobile (and at 0 inside `<main>` on desktop).
 */
export const SHELL_STICKY_TOP_CLASS = "top-[var(--shell-top-offset,0px)]";

/** Minimal slice of `Document` the helpers read (so tests can pass a stub). */
export interface ShellScrollDocument {
  querySelector: (selector: string) => Element | null;
  scrollingElement: Element | null;
  documentElement: Element;
  defaultView: {
    getComputedStyle: (element: Element) => { overflowY: string };
  } | null;
}

/** `overflow-y` values that make an element a scroll container. */
export function isScrollableOverflow({
  overflowY,
}: {
  overflowY: string;
}): boolean {
  return overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
}

function currentDocument(): ShellScrollDocument | undefined {
  return typeof document === "undefined"
    ? undefined
    : (document as unknown as ShellScrollDocument);
}

/** The shell's marked `<main>`, when mounted. */
export function getShellMain({
  doc = currentDocument(),
}: { doc?: ShellScrollDocument } = {}): HTMLElement | undefined {
  const main = doc?.querySelector(`[${SHELL_SCROLL_ATTR}]`);
  return (main as HTMLElement | null) ?? undefined;
}

/**
 * True when the DOCUMENT scrolls the page (below lg, or no shell mounted),
 * false when the shell's `<main>` does.
 */
export function isShellPageScroll({
  doc = currentDocument(),
}: { doc?: ShellScrollDocument } = {}): boolean {
  const main = getShellMain({ doc });
  if (!main || !doc?.defaultView) return true;
  return !isScrollableOverflow(doc.defaultView.getComputedStyle(main));
}

/** The element that scrolls the page right now. */
export function getShellScrollElement({
  doc = currentDocument(),
}: { doc?: ShellScrollDocument } = {}): HTMLElement {
  const main = getShellMain({ doc });
  if (main && !isShellPageScroll({ doc })) return main;
  return (doc?.scrollingElement ?? doc?.documentElement) as HTMLElement;
}

export interface ShellScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  /** Height of the visible scrollport. */
  clientHeight: number;
  /** Distance from the viewport top to the top of the scrollport (0 for the document). */
  viewportTop: number;
}

/** Scroll position and size of whatever scrolls the page. */
export function getShellScrollMetrics({
  doc = currentDocument(),
}: { doc?: ShellScrollDocument } = {}): ShellScrollMetrics {
  const element = getShellScrollElement({ doc });
  const pageScroll = isShellPageScroll({ doc });
  return {
    scrollTop: element.scrollTop,
    scrollHeight: element.scrollHeight,
    clientHeight: pageScroll
      ? (globalThis.innerHeight ?? element.clientHeight)
      : element.clientHeight,
    viewportTop: pageScroll ? 0 : element.getBoundingClientRect().top,
  };
}

/**
 * Height of what pins over the top of the page's scrollport: the sticky top
 * bar below lg (document scroll), 0 at lg+ (the bar sits above `<main>`).
 * Measured, so a taller bar or a safe-area inset is accounted for.
 */
export function getShellStickyTopInset({
  doc = currentDocument(),
}: { doc?: ShellScrollDocument } = {}): number {
  if (!isShellPageScroll({ doc })) return 0;
  const bar = doc?.querySelector(`[${SHELL_TOPBAR_ATTR}]`);
  return bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
}

/** How close to the end counts as "at the bottom" (sub-pixel rounding). */
const AT_BOTTOM_TOLERANCE_PX = 2;

/** True when the page is scrolled past the top and reaches its end. */
export function isShellAtBottom({
  metrics,
}: {
  metrics: ShellScrollMetrics;
}): boolean {
  return (
    metrics.scrollTop > 0 &&
    metrics.scrollTop + metrics.clientHeight >=
      metrics.scrollHeight - AT_BOTTOM_TOLERANCE_PX
  );
}

/** Scroll the page (whatever scrolls it) to `top`. */
export function scrollShellTo({
  top,
  behavior = "auto",
  doc = currentDocument(),
}: {
  top: number;
  behavior?: ScrollBehavior;
  doc?: ShellScrollDocument;
}): void {
  const element = getShellScrollElement({ doc });
  if (typeof element.scrollTo === "function") {
    element.scrollTo({ top, behavior });
  } else {
    element.scrollTop = top;
  }
}

/**
 * Listen for the page scrolling, whichever element scrolls it: the document
 * below lg, `<main>` at lg+. `scroll` does not bubble, so one capture
 * listener on the document sees both; element scrolls from anywhere else
 * (a code block, a table) are filtered out. Returns the unsubscribe function.
 */
export function subscribeShellScroll({
  onScroll,
  doc = typeof document === "undefined" ? undefined : document,
}: {
  onScroll: () => void;
  doc?: Document | undefined;
}): () => void {
  if (!doc) return () => {};
  const listener = (event: Event) => {
    const target = event.target;
    if (target === doc) {
      onScroll();
      return;
    }
    if (
      target !== null &&
      typeof (target as Element).hasAttribute === "function" &&
      (target as Element).hasAttribute(SHELL_SCROLL_ATTR)
    ) {
      onScroll();
    }
  };
  doc.addEventListener("scroll", listener, { capture: true, passive: true });
  return () => doc.removeEventListener("scroll", listener, { capture: true });
}
