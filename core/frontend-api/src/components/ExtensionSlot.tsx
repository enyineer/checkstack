import { memo, useRef, type ComponentType, type ReactNode } from "react";
import type { Extension, SlotContext } from "../plugin";
import type { SlotDefinition } from "../slots";
import { useSlotExtensions } from "../use-slot-extensions";
import {
  ContributionFallbackContext,
  getLazyContribution,
} from "./LazyContribution";
import {
  slotContextUnchanged,
  warnOnUnstableSlotContext,
} from "../slot-context";

export { slotContextEquals } from "../slot-context";

/**
 * Render a single extension's UI, handling both contribution kinds: an eager
 * `component` renders directly; a lazy `load` renders through
 * {@link getLazyContribution} (code-split + Suspense + per-plugin error
 * boundary). Use this when you drive rendering yourself from
 * {@link useSlotExtensions} (e.g. a tab bar that renders only the active tab);
 * for rendering ALL of a slot's extensions, use {@link ExtensionSlot}.
 */
export function ExtensionComponent<
  TSlot extends SlotDefinition<unknown, unknown>
>({
  extension,
  context,
  fallback,
}: {
  extension: Extension<TSlot>;
  context?: SlotContext<TSlot>;
  /**
   * Shown in place of a lazy (`load`) extension while its chunk loads, so a
   * host that must keep its layout stable can reserve the frame. Nothing by
   * default. Ignored by eager extensions.
   */
  fallback?: ReactNode;
}) {
  // The slot's context was type-checked against this extension at registration
  // time (createSlotExtension); it's erased to a props bag for rendering.
  const props = (context ?? {}) as Record<string, unknown>;

  if (extension.component) {
    const Component = extension.component as ComponentType<
      Record<string, unknown>
    >;
    return <Component {...props} />;
  }
  if (extension.load) {
    const Lazy = getLazyContribution({
      id: extension.id,
      load: extension.load as () => Promise<{
        default: ComponentType<Record<string, unknown>>;
      }>,
    });
    return fallback === undefined ? (
      <Lazy {...props} />
    ) : (
      <ContributionFallbackContext.Provider value={fallback}>
        <Lazy {...props} />
      </ContributionFallbackContext.Provider>
    );
  }
  return null;
}

/**
 * Memoized extension renderer used by {@link ExtensionSlot}. A slot mounted
 * per ROW (e.g. the catalog manager's system actions, where every visible row
 * hosts several plugin fillers, each running auth/query hooks) would
 * otherwise re-render EVERY filler on EVERY parent render - typing in the
 * table's filter re-ran hundreds of hook trees and profiled as a
 * GC-dominated main-thread storm. Extensions are registry-stable and contexts
 * compare by value, so an unchanged row costs nothing on a parent render.
 *
 * For the bail-out to work, slot call sites must keep context VALUES
 * referentially stable: primitives are free; memoize arrays/objects/functions
 * (e.g. `visibleSystemIds` via `useMemo`). A per-row slot can instead declare
 * a `contextKey` (see `createSlot`), which replaces the value comparison with a
 * comparison of exactly the entries the key names. In development
 * {@link ExtensionSlot} warns once per slot when a value is rebuilt on every
 * render.
 */
const MemoizedExtensionComponent = memo(
  ExtensionComponent,
  (prev, next) =>
    prev.extension === next.extension &&
    slotContextUnchanged({
      slot: next.extension.slot,
      // The generic context is erased to a props bag at render time (see
      // ExtensionComponent); the comparator reads it the same way.
      prev: prev.context as Record<string, unknown> | undefined,
      next: next.context as Record<string, unknown> | undefined,
    }),
  // React.memo erases ExtensionComponent's generic signature; restore it so
  // call sites keep full slot-context type checking.
) as typeof ExtensionComponent;

/**
 * Type-safe props for ExtensionSlot.
 * Extracts the context type from the slot definition itself,
 * ensuring the context matches what the slot expects.
 */
type ExtensionSlotProps<TSlot extends SlotDefinition<unknown, unknown>> =
  SlotContext<TSlot> extends undefined
    ? { slot: TSlot; context?: undefined }
    : { slot: TSlot; context: SlotContext<TSlot> };

/**
 * Renders all extensions registered for the given slot.
 *
 * Subscribes to the plugin registry (via {@link useSlotExtensions}), so
 * extensions contributed by plugins loaded AT RUNTIME (installed remotely)
 * appear without a manual refresh. Eager (`component`) extensions render
 * directly; lazy (`load`) extensions render through {@link getLazyContribution}
 * (code-split + Suspense + per-plugin error boundary).
 *
 * @example
 * ```tsx
 * // Slot with context - context is required and type-checked
 * <ExtensionSlot slot={SystemStateBadgesSlot} context={{ system }} />
 *
 * // Slot without context
 * <ExtensionSlot slot={ShellHeadlessSlot} />
 * ```
 */
export function ExtensionSlot<TSlot extends SlotDefinition<unknown, unknown>>({
  slot,
  context,
}: ExtensionSlotProps<TSlot>) {
  const extensions = useSlotExtensions(slot);

  // Development only: remember the previous context so a value rebuilt on every
  // render (the usual way the memo bail-out silently stops working) is reported.
  const previousContext = useRef<Record<string, unknown> | undefined>(undefined);
  const currentContext = context as Record<string, unknown> | undefined;
  warnOnUnstableSlotContext({
    slot,
    prev: previousContext.current,
    next: currentContext,
  });
  previousContext.current = currentContext;

  if (extensions.length === 0) {
    return <></>;
  }

  // Sort by priority (ascending, lower first) when the extension declares one.
  // Extensions without a priority default to 0. Uses a stable sort so
  // equal-priority extensions keep their registration order.
  const sorted = extensions.toSorted(
    (a, b) =>
      ((a.metadata as { priority?: number } | undefined)?.priority ?? 0) -
      ((b.metadata as { priority?: number } | undefined)?.priority ?? 0),
  );

  return (
    <>
      {sorted.map((ext) => (
        <MemoizedExtensionComponent
          key={ext.id}
          extension={ext}
          context={context}
        />
      ))}
    </>
  );
}
