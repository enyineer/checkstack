import { useEffect, useId, useRef, useSyncExternalStore } from "react";

/**
 * Small shared state of the Home page (`/`). The shell owns the page layout,
 * but the facts it needs (is Home "red", the saved layout, the previous visit)
 * live in the triage plugin. Instead of the shell importing triage, the
 * plugin REPORTS them here and anyone may read them: the platform defines the
 * contract, the owning plugin supplies the values.
 *
 * It is a tiny module-level store (UI state of the current tab, never a source
 * of truth). A reporter's value is removed when its component unmounts, so
 * leaving Home resets everything.
 */

// ─── Generic keyed store ─────────────────────────────────────────────────────

interface Store<TState> {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => TState;
  set: (args: { key: string; state: TState }) => void;
  clear: (args: { key: string }) => void;
}

function createReportStore<TState>({
  combine,
  empty,
}: {
  /** Folds every reporter's value (in report order) into the one readers see. */
  combine: (states: readonly TState[]) => TState;
  empty: TState;
}): Store<TState> {
  const reports = new Map<string, TState>();
  const listeners = new Set<() => void>();
  let snapshot = empty;
  const refresh = () => {
    const next = reports.size === 0 ? empty : combine([...reports.values()]);
    snapshot = next;
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    set({ key, state }) {
      reports.set(key, state);
      refresh();
    },
    clear({ key }) {
      if (reports.delete(key)) refresh();
    },
  };
}

/** A reporter hook: returns a stable `report` and clears it on unmount. */
function useReporter<TState>({
  store,
}: {
  store: Store<TState>;
}): (state: TState) => void {
  const key = useId();
  const reported = useRef(false);
  useEffect(
    () => () => {
      if (reported.current) store.clear({ key });
    },
    [key, store],
  );
  const reporter = useRef((state: TState) => {
    reported.current = true;
    store.set({ key, state });
  });
  return reporter.current;
}

function useStoreState<TState>({ store }: { store: Store<TState> }): TState {
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
}

// ─── Attention (is Home red?) ────────────────────────────────────────────────

/** Whether anything on Home needs attention right now. */
export interface HomeAttentionState {
  /** Any visible group is Down or Degraded, or an active incident exists. */
  red: boolean;
  /** At least one reporter has an answer (false while everything loads). */
  loaded: boolean;
}

const EMPTY_ATTENTION: HomeAttentionState = { red: false, loaded: false };

/**
 * Fold the attention reports: red when ANY reporter is red, loaded when ANY
 * reporter is loaded. A reporter that is still loading (`loaded: false`)
 * contributes nothing, so a slow reporter never hides a red one.
 */
export function combineHomeAttention({
  states,
}: {
  states: readonly HomeAttentionState[];
}): HomeAttentionState {
  const answered = states.filter((state) => state.loaded);
  if (answered.length === 0) return EMPTY_ATTENTION;
  return { red: answered.some((state) => state.red), loaded: true };
}

const attentionStore = createReportStore<HomeAttentionState>({
  combine: (states) => combineHomeAttention({ states }),
  empty: EMPTY_ATTENTION,
});

/** Read whether Home is "red". Any section may read it. */
export function useHomeAttention(): HomeAttentionState {
  return useStoreState({ store: attentionStore });
}

/**
 * Report this component's share of Home's attention state. Several
 * components may report (the triage queue for Down / Degraded groups, the
 * incidents line for an active incident); Home is red when any is red. The
 * report is removed when the reporting component unmounts.
 *
 * @public A filler of a Home slot reports that it shows a problem.
 */
export function useReportHomeAttention(): (state: HomeAttentionState) => void {
  return useReporter({ store: attentionStore });
}

/**
 * Convenience for a reporter: call `useReportHomeAttentionState(state)` and it
 * reports on change. Equivalent to `useReportHomeAttention()` plus an effect.
 */
export function useReportHomeAttentionState(state: HomeAttentionState): void {
  const report = useReportHomeAttention();
  const { red, loaded } = state;
  useEffect(() => {
    report({ red, loaded });
  }, [report, red, loaded]);
}

// ─── Top band settled (is the header's data answered?) ───────────────────────

const SETTLED_EMPTY = false;

/**
 * Fold the "top band settled" reports: settled when ANY reporter says so. A
 * section that is still loading reports `false` and contributes nothing, so
 * one slow reporter never holds the band back once another has answered.
 */
export function combineHomeTopSettled({
  states,
}: {
  states: readonly boolean[];
}): boolean {
  return states.some(Boolean);
}

const topSettledStore = createReportStore<boolean>({
  combine: (states) => combineHomeTopSettled({ states }),
  empty: SETTLED_EMPTY,
});

/**
 * Has the top band's data settled (answered, failed or denied)? The shell
 * keeps the lower band back until it has, because the top band's data decides
 * its height (the queue is taller or shorter than its loading frame), and a
 * lower band mounted earlier would be pushed around by that answer. Always
 * pair it with a timeout: a top section that never reports (a failed chunk)
 * must not hide the lower band forever.
 */
export function useHomeTopSettled(): boolean {
  return useStoreState({ store: topSettledStore });
}

/**
 * Report whether this top-band section's data has settled. Error and denial
 * count as settled; only a pending first read does not.
 */
export function useReportHomeTopSettled(settled: boolean): void {
  const report = useReporter({ store: topSettledStore });
  useEffect(() => {
    report(settled);
  }, [report, settled]);
}

// ─── Last visit ──────────────────────────────────────────────────────────────

/** The visit before this one, for "changed since your last visit". */
export interface HomeLastVisitState {
  /** The previous visit is known (the preference answered). */
  loaded: boolean;
  /** ISO time of the previous visit; null on a first visit or a guest. */
  previousVisitAt: string | null;
}

const EMPTY_LAST_VISIT: HomeLastVisitState = {
  loaded: false,
  previousVisitAt: null,
};

const lastVisitStore = createReportStore<HomeLastVisitState>({
  combine: (states) => states.at(-1) ?? EMPTY_LAST_VISIT,
  empty: EMPTY_LAST_VISIT,
});

/**
 * The time of the visit BEFORE this one (Home records the current visit when
 * it opens, but this value stays the previous one for the whole visit).
 */
export function useHomeLastVisit(): HomeLastVisitState {
  return useStoreState({ store: lastVisitStore });
}

/** Report the previous visit (the triage plugin does). */
export function useReportHomeLastVisit(): (state: HomeLastVisitState) => void {
  return useReporter({ store: lastVisitStore });
}

// ─── Layout preferences (hidden lower-band sections) ─────────────────────────

/** The user's saved Home layout. */
export interface HomeLayoutState {
  loaded: boolean;
  /** Ids of lower-band sections the user hid. */
  hiddenSections: readonly string[];
  /** Save the hidden sections; undefined when the caller cannot save (guest). */
  setHiddenSections: ((ids: readonly string[]) => void) | undefined;
}

const EMPTY_LAYOUT: HomeLayoutState = {
  loaded: false,
  hiddenSections: [],
  setHiddenSections: undefined,
};

const layoutStore = createReportStore<HomeLayoutState>({
  combine: (states) => states.at(-1) ?? EMPTY_LAYOUT,
  empty: EMPTY_LAYOUT,
});

/** The saved Home layout (what the shell hides, and the Customize menu). */
export function useHomeLayout(): HomeLayoutState {
  return useStoreState({ store: layoutStore });
}

/** Report the saved Home layout (the triage plugin does). */
export function useReportHomeLayout(): (state: HomeLayoutState) => void {
  return useReporter({ store: layoutStore });
}
