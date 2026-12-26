import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import {
  getShellScrollElement,
  getShellScrollMetrics,
  getShellStickyTopInset,
  scrollShellTo,
  subscribeShellScroll,
} from "@checkstack/ui";
import {
  canScrollTo,
  createScrollPositionStore,
  decideScrollAction,
  mayRestoreFirstEntry,
  scrollPositionKey,
  type ScrollAction,
} from "./scroll-restoration.logic";

/** How long lazy content gets to arrive before a restore gives up. */
const RESTORE_TIMEOUT_MS = 2000;

/**
 * Retry `attempt` every frame until it succeeds, the timeout passes, or the
 * user scrolls themselves (their input wins over a late restore).
 */
function runUntilDone({
  attempt,
  timeoutMs = RESTORE_TIMEOUT_MS,
}: {
  attempt: () => boolean;
  timeoutMs?: number;
}): () => void {
  const started = performance.now();
  let frame = 0;
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    cancelAnimationFrame(frame);
    globalThis.removeEventListener("wheel", cancel);
    globalThis.removeEventListener("touchstart", cancel);
    globalThis.removeEventListener("keydown", cancel);
  };
  const step = () => {
    if (cancelled) return;
    if (attempt() || performance.now() - started > timeoutMs) {
      cancel();
      return;
    }
    frame = requestAnimationFrame(step);
  };
  globalThis.addEventListener("wheel", cancel, { passive: true });
  globalThis.addEventListener("touchstart", cancel, { passive: true });
  globalThis.addEventListener("keydown", cancel);
  step();
  return cancel;
}

function apply({ action }: { action: ScrollAction }): (() => void) | undefined {
  switch (action.kind) {
    case "none": {
      return undefined;
    }
    case "top": {
      scrollShellTo({ top: 0 });
      return undefined;
    }
    case "restore": {
      return runUntilDone({
        attempt: () => {
          const element = getShellScrollElement();
          const reachable = canScrollTo({
            top: action.top,
            scrollHeight: element.scrollHeight,
            clientHeight: element.clientHeight,
          });
          if (reachable) scrollShellTo({ top: action.top });
          return reachable;
        },
      });
    }
    case "hash": {
      return runUntilDone({
        attempt: () => {
          const target = document.querySelector(`#${CSS.escape(action.id)}`);
          if (!target) return false;
          const { scrollTop, viewportTop } = getShellScrollMetrics();
          const delta =
            target.getBoundingClientRect().top -
            viewportTop -
            getShellStickyTopInset();
          scrollShellTo({ top: scrollTop + delta });
          return true;
        },
      });
    }
  }
}

/** "navigate", "reload" or "back_forward"; undefined where the browser does not say. */
function pageLoadType(): string | undefined {
  const [entry] = performance.getEntriesByType("navigation");
  return entry instanceof PerformanceNavigationTiming ? entry.type : undefined;
}

/**
 * Scroll behavior across navigations, for whatever scrolls the page (the
 * document below md, `<main>` from md up; see `shell-scroll` in core/ui).
 * React Router's `<ScrollRestoration>` needs a data router and only knows the
 * window, so the shell (a `BrowserRouter`) does it here:
 *
 * - every history entry's scroll position is remembered (per tab session);
 * - back/forward restores it, waiting for lazy page content to be tall enough;
 * - a new page starts at the top; a filter/tab change on the same page does not.
 *
 * Takes over from the browser (`history.scrollRestoration = "manual"`), which
 * restores the document too early for an app that mounts its pages lazily.
 */
export function ShellScrollRestoration(): null {
  const location = useLocation();
  const navigationType = useNavigationType();
  const store = useRef(
    createScrollPositionStore({
      storage: typeof sessionStorage === "undefined" ? undefined : sessionStorage,
    }),
  );
  const positionKey = scrollPositionKey(location);
  const keyRef = useRef(positionKey);
  const previousPathname = useRef<string | undefined>(undefined);

  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => {
      history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    const save = () => {
      frame = 0;
      store.current.set({
        key: keyRef.current,
        top: getShellScrollElement().scrollTop,
      });
    };
    const unsubscribe = subscribeShellScroll({
      onScroll: () => {
        if (frame === 0) frame = requestAnimationFrame(save);
      },
    });
    return () => {
      unsubscribe();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);

  useLayoutEffect(() => {
    keyRef.current = positionKey;
    const action = decideScrollAction({
      navigationType,
      previousPathname: previousPathname.current,
      pathname: location.pathname,
      hash: location.hash,
      saved: mayRestoreFirstEntry({
        previousPathname: previousPathname.current,
        pageLoad: pageLoadType(),
      })
        ? store.current.get(positionKey)
        : undefined,
    });
    previousPathname.current = location.pathname;
    return apply({ action });
  }, [positionKey, location.pathname, location.hash, navigationType]);

  return null;
}
