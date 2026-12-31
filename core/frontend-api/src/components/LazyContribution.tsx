import { loadErrorText } from "@checkstack/common";
import { createRegisteredContext } from "../registered-context";
import React, {
  Suspense,
  useContext,
  type ComponentType,
} from "react";
import { reportCaughtError } from "../caught-errors";

/**
 * Framework-owned wrapper for a lazily-loaded plugin contribution (a route page
 * or a heavy slot extension declared via a `load` thunk).
 *
 * It does three things a plugin should NOT have to reimplement:
 *  1. `React.lazy(load)` — code-splits the contribution so its chunk is fetched
 *     on demand, not in the initial app load.
 *  2. `<Suspense>` — shows a fallback while the chunk loads.
 *  3. `<PluginErrorBoundary>` — contains a load/render failure to this one
 *     contribution. A third-party plugin that throws (bad bundle, runtime
 *     error) degrades to a small inline fallback instead of white-screening the
 *     whole shell. This is essential once external plugins exist.
 *
 * Components are cached by a stable `id` so the same `React.lazy` instance is
 * reused across renders (recreating it would discard its loaded state and
 * remount on every parent render). The entry is tied to the `load` function it
 * was built from: a plugin reinstalled at another version registers new loaders
 * under the same ids, and must get components that load its new code.
 */

export interface PluginErrorBoundaryProps {
  /** Human-readable contribution id, used in the console error + fallback. */
  label: string;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Default fallback for a contribution that throws without a caller-supplied
 * `errorFallback`. Kept framework-agnostic (plain markup + design-token classes)
 * so `frontend-api` doesn't have to depend on `@checkstack/ui`; route pages pass
 * a richer `QueryErrorState`-style card via `errorFallback`. Visible and
 * actionable rather than the previous invisible `null`, so a broken slot
 * extension degrades to a small notice instead of silently vanishing.
 */
function DefaultContributionFallback() {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      <span>{loadErrorText({ thing: "this section" })}</span>
      <button
        type="button"
        onClick={() => globalThis.location.reload()}
        className="font-medium underline underline-offset-2 hover:no-underline [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
      >
        Reload
      </button>
    </div>
  );
}

interface PluginErrorBoundaryState {
  hasError: boolean;
}

/**
 * Error boundary around ONE plugin contribution. Lazy contributions get it
 * from {@link getLazyContribution}; eager slot components get it from
 * `ExtensionComponent`, so a filler that throws is contained to its own spot
 * and never unmounts the slot, its siblings or the host.
 */
export class PluginErrorBoundary extends React.Component<
  PluginErrorBoundaryProps,
  PluginErrorBoundaryState
> {
  state: PluginErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PluginErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error(
      `❌ Plugin contribution "${this.props.label}" failed to load/render:`,
      error,
    );
    // Observable by opt-in usage reporting (a no-op without a subscriber).
    reportCaughtError({ error });
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? <DefaultContributionFallback />;
    }
    return this.props.children;
  }
}

/**
 * What a lazy contribution shows while its chunk loads. Lazy components are
 * shared across call sites (cached by `load`), so the fallback cannot be baked
 * into the component; the host that renders it provides one through this
 * context (see `ExtensionComponent`'s `fallback`). Nothing by default.
 */
export const ContributionFallbackContext = createRegisteredContext<React.ReactNode>(
  "frontend-api.ContributionFallbackContext",
  null);

/**
 * Clears the provided fallback for everything inside it: only the contribution
 * the host asked about shows the host's fallback, never a lazy contribution
 * nested in it (or in the fallback itself, which would recurse).
 */
const NoContributionFallback: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <ContributionFallbackContext.Provider value={null}>
    {children}
  </ContributionFallbackContext.Provider>
);

/** Props a plugin contribution component may receive (slot context, or none). */
type ContributionProps = Record<string, unknown>;

type LazyLoader = () => Promise<{ default: ComponentType<ContributionProps> }>;

interface GetLazyContributionArgs {
  /** Stable identity for caching (route path or extension id). */
  id: string;
  load: LazyLoader;
  /**
   * Shown while the chunk loads. Defaults to what the rendering host provides
   * through {@link ContributionFallbackContext} (nothing when it provides none).
   */
  suspenseFallback?: React.ReactNode;
  /**
   * Shown if the chunk fails to load/render. Defaults to a small, visible
   * "this section failed to load" notice with a reload action.
   */
  errorFallback?: React.ReactNode;
}

// Cache keyed by `id` so the lazy component (and its loaded state) is stable
// across renders, valid only for the `load` it was built from. Contributions
// have heterogeneous prop shapes, so the cache is typed by the shared
// `ContributionProps` upper bound.
/** @perCopy A cache: the shell renders every contribution through one copy. */
const lazyComponentCache = new Map<
  string,
  { load: LazyLoader; component: ComponentType<ContributionProps> }
>();

// The same `load` function always yields the same component, whatever the id.
// Two routes that render one page (a list and the list with a row selected)
// pass one shared `load`, so moving between them keeps the page mounted - and
// its pagination, date range and scroll - instead of remounting a fresh copy.
/** @perCopy A cache: the shell renders every contribution through one copy. */
const lazyComponentByLoad = new WeakMap<
  LazyLoader,
  ComponentType<ContributionProps>
>();

/**
 * Return a stable component that lazily loads `load` and renders it inside a
 * Suspense + error boundary. Safe to call on every render: memoized by `id`
 * while `load` is the same function, rebuilt when it changes. Calls that pass
 * the SAME `load` function (under any id) share one component, so React keeps
 * the rendered page when navigation moves between their routes; the first
 * call's fallbacks and error label apply.
 */
export function getLazyContribution({
  id,
  load,
  suspenseFallback,
  // Left undefined when the caller passes nothing, so `PluginErrorBoundary`
  // falls back to its visible default notice rather than rendering nothing.
  errorFallback,
}: GetLazyContributionArgs): ComponentType<ContributionProps> {
  const cached = lazyComponentCache.get(id);
  if (cached?.load === load) {
    return cached.component;
  }
  const shared = lazyComponentByLoad.get(load);
  if (shared) {
    lazyComponentCache.set(id, { load, component: shared });
    return shared;
  }

  const Lazy = React.lazy(load);
  const Wrapped: ComponentType<ContributionProps> = (props) => {
    const hostFallback = useContext(ContributionFallbackContext);
    const fallback = suspenseFallback ?? hostFallback;
    return (
      <PluginErrorBoundary label={id} fallback={errorFallback}>
        <Suspense
          fallback={
            fallback === null ? null : (
              <NoContributionFallback>{fallback}</NoContributionFallback>
            )
          }
        >
          <NoContributionFallback>
            <Lazy {...props} />
          </NoContributionFallback>
        </Suspense>
      </PluginErrorBoundary>
    );
  };
  Wrapped.displayName = `LazyContribution(${id})`;

  lazyComponentCache.set(id, { load, component: Wrapped });
  lazyComponentByLoad.set(load, Wrapped);
  return Wrapped;
}
