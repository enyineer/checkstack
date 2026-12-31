import { useEffect, useMemo, useReducer } from "react";
import {
  evaluateGate,
  type GatePrincipal,
  type ProcedureWithMeta,
} from "@checkstack/common";
import { readsGate } from "@checkstack/common/host";
import { pluginRegistry } from "./plugin-registry";
import type { Extension, SlotMetadata } from "./plugin";
import type { SlotDefinition } from "./slots";
import { useOptionalApi } from "./api-context";
import { accessApiRef } from "./core-apis";

/**
 * Strongly-typed extension entry returned by `useSlotExtensions`.
 *
 * `metadata` is typed by the slot's metadata parameter: `undefined` for slots
 * that declare none, optional when every field of the metadata is optional.
 */
export type SlotExtensionEntry<TSlot extends SlotDefinition<unknown, unknown>> =
  Extension<TSlot> & {
    metadata: SlotMetadataOf<TSlot>;
  };

/**
 * What a consumer reads from `entry.metadata`: the slot's metadata type, or
 * `| undefined` when every field is optional (a filler may omit the object).
 */
export type SlotMetadataOf<TSlot extends SlotDefinition<unknown, unknown>> =
  SlotMetadata<TSlot> extends undefined
    ? undefined
    : Record<never, never> extends SlotMetadata<TSlot>
      ? SlotMetadata<TSlot> | undefined
      : SlotMetadata<TSlot>;

/**
 * PURE: the extensions a caller may see, by the `reads` each declared
 * (`readsGate`, evaluated with `evaluateGate`). An extension without reads is
 * always kept. While the caller's facts are loading, an extension is kept only
 * when its gate already passes (gates add access, never take it away, so a
 * pass is final). Returns the input array itself when nothing is dropped, so
 * the result stays referentially stable.
 */
export function filterReadableExtensions<
  TExtension extends { reads?: readonly ProcedureWithMeta[] },
>({
  extensions,
  principal,
}: {
  extensions: readonly TExtension[];
  /** `undefined`: no access API in this tree (an isolated test), no gating. */
  principal: GatePrincipal | undefined;
}): readonly TExtension[] {
  if (!principal) return extensions;
  const kept = extensions.filter((extension) => {
    const gate = readsGate({ reads: extension.reads ?? [] });
    return gate === undefined || evaluateGate({ gate, principal });
  });
  return kept.length === extensions.length ? extensions : kept;
}

/**
 * Subscribe to the extensions registered for a slot that the caller may see.
 *
 * Re-renders when plugins are registered/unregistered. Every host goes through
 * this hook (directly or via `<ExtensionSlot>`), so an extension that declared
 * `reads` is left out for a caller who may not read them: Home sections, system
 * tabs, dashboard widgets and plain slot fillers never show up for a caller who
 * cannot read their content. Use this hook when the consumer needs to do more
 * than just render extensions inline (e.g. read metadata to build a tab bar).
 * For pure render-and-pass-context use, `<ExtensionSlot slot={...} />` remains
 * simpler.
 */
export function useSlotExtensions<TSlot extends SlotDefinition<unknown, unknown>>(
  slot: TSlot,
): readonly SlotExtensionEntry<TSlot>[] {
  const [, forceUpdate] = useReducer((x: number) => x + 1, 0);

  useEffect(() => {
    return pluginRegistry.subscribe(forceUpdate);
  }, []);

  const extensions = pluginRegistry.getExtensions(
    slot.id,
  ) as SlotExtensionEntry<TSlot>[];
  // The access API is always present in the app; an isolated test or story
  // without one renders every extension. Its presence never changes within a
  // tree, so the conditional hook call is stable.
  const accessApi = useOptionalApi(accessApiRef);
  const principal = accessApi?.useGatePrincipal().principal;
  return useMemo(
    () => filterReadableExtensions({ extensions, principal }),
    [extensions, principal],
  );
}

// Re-export helper types alongside the hook.
export type { SlotMetadata, SlotContext } from "./plugin";
