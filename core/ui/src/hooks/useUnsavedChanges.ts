import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { UNSAFE_LocationContext, UNSAFE_NavigationContext, parsePath, useInRouterContext, type To } from "react-router";

/** Default copy shown in the discard confirmation prompt. */
export const DEFAULT_DISCARD_MESSAGE =
  "You have unsaved changes. Are you sure you want to leave?";

/**
 * Pure decision for an in-app navigation guard: block a transition only when the
 * form is dirty AND we're actually moving to a different location. Kept as a
 * unit-testable pure helper (see {@link useUnsavedChanges}).
 */
export const shouldBlockNavigation = ({
  isDirty,
  currentPathname,
  nextPathname,
}: {
  isDirty: boolean;
  currentPathname: string;
  nextPathname: string;
}): boolean => isDirty && currentPathname !== nextPathname;

export interface UseUnsavedChangesOptions {
  /** Whether the guarded form currently has unsaved changes. */
  isDirty: boolean;
  /** Message used for the `beforeunload` prompt. */
  message?: string;
  /**
   * Also hold in-app navigations (links, `navigate()`) to another page while
   * dirty, until `confirmDiscard` / `cancelDiscard`. Only for a caller that
   * resolves `isBlocked` (as `useUnsavedChangesGuard` does); a held
   * navigation nobody resolves would never happen. Default `false`.
   */
  blockNavigation?: boolean;
}

export interface UseUnsavedChangesResult {
  /** Whether an in-app navigation is held, awaiting confirmation. */
  isBlocked: boolean;
  /** Discard the changes and carry out the held navigation. No-op when nothing is held. */
  confirmDiscard: () => void;
  /** Drop the held navigation and stay on the page. No-op when nothing is held. */
  cancelDiscard: () => void;
  /**
   * The edits were just SAVED: stop guarding at once, before the form's own
   * `isDirty` re-renders to false, so a navigation in the same tick (e.g. to
   * the object a create just made) is not held and asked about. Guarding
   * resumes the next time `isDirty` turns true.
   */
  markSaved: () => void;
}

function pathnameOf(to: To): string | undefined {
  const path = typeof to === "string" ? parsePath(to) : to;
  return path.pathname;
}

/**
 * Guard against losing unsaved form edits.
 *
 * - Installs a `beforeunload` listener while `isDirty` so closing the tab / a
 *   hard reload triggers the browser's native confirm prompt.
 * - With `blockNavigation`, holds in-app navigations to ANOTHER page while
 *   dirty. The app mounts a `<BrowserRouter>` (not a data router), where
 *   `useBlocker` throws, so the hook wraps the router's navigator
 *   (`push` / `replace`) for as long as the form is dirty and restores it
 *   after. Same-page transitions (search params, hash) pass through
 *   ({@link shouldBlockNavigation}). The browser's own Back button is not
 *   held (a popstate cannot be cancelled); `beforeunload` still covers
 *   leaving the app.
 */
export function useUnsavedChanges({
  isDirty,
  message = DEFAULT_DISCARD_MESSAGE,
  blockNavigation = false,
}: UseUnsavedChangesOptions): UseUnsavedChangesResult {
  // Set by `markSaved`, cleared once the form is clean again (the next edit
  // guards again). A ref, so a navigation in the same tick already sees it.
  const savedRef = useRef(false);
  useEffect(() => {
    if (!isDirty) savedRef.current = false;
  }, [isDirty]);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      if (savedRef.current) return;
      event.preventDefault();
      // Legacy browsers require setting returnValue to trigger the prompt.
      event.returnValue = message;
      return message;
    };
    globalThis.addEventListener("beforeunload", handler);
    return () => {
      globalThis.removeEventListener("beforeunload", handler);
    };
  }, [isDirty, message]);

  const inRouter = useInRouterContext();
  const navigation = useContext(UNSAFE_NavigationContext);
  const navigator = inRouter ? navigation?.navigator : undefined;
  // Context reads (not `useLocation`, which throws outside a router).
  const currentPathname = useContext(UNSAFE_LocationContext)?.location?.pathname ?? "";
  const [held, setHeld] = useState<{ run: () => void } | undefined>();

  useEffect(() => {
    if (!blockNavigation || !isDirty || !navigator) return;
    const push = navigator.push;
    const replace = navigator.replace;
    const hold =
      (original: typeof push) =>
      (...args: Parameters<typeof push>): void => {
        const nextPathname = pathnameOf(args[0]);
        if (
          savedRef.current ||
          nextPathname === undefined ||
          !shouldBlockNavigation({ isDirty: true, currentPathname, nextPathname })
        ) {
          original.apply(navigator, args);
          return;
        }
        setHeld({ run: () => original.apply(navigator, args) });
      };
    navigator.push = hold(push);
    navigator.replace = hold(replace);
    return () => {
      navigator.push = push;
      navigator.replace = replace;
    };
  }, [blockNavigation, isDirty, navigator, currentPathname]);

  const confirmDiscard = useCallback(() => {
    setHeld((current) => {
      // Run after the state update, with the original navigator restored.
      if (current) queueMicrotask(current.run);
      return;
    });
  }, []);

  const cancelDiscard = useCallback(() => setHeld(undefined), []);

  const markSaved = useCallback(() => {
    savedRef.current = true;
  }, []);

  return {
    isBlocked: held !== undefined,
    confirmDiscard,
    cancelDiscard,
    markSaved,
  };
}

