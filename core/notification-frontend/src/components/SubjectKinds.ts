import { useMemo, type ComponentType } from "react";
import { Box } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { createSlot, useSlotExtensions } from "@checkstack/frontend-api";

/**
 * Frontend rendering metadata for a notification subject `kind`. Domain
 * plugins declare their kinds as extensions of {@link SubjectKindSlot} so the
 * bell and notifications page can show kind-appropriate icons and labels.
 *
 * Kinds are namespaced as `<pluginId>.<localKind>` (matching the backend
 * convention enforced by `NotificationSubjectSchema`). Unknown kinds
 * (e.g., from a plugin the current user hasn't installed) fall back to a
 * generic chip.
 */
export interface SubjectKindRenderer {
  /** Human-readable singular label, e.g., "System". */
  label: string;
  /** Lucide icon component shown in the chip. */
  icon: LucideIcon | ComponentType<{ className?: string }>;
}

/** Metadata of a {@link SubjectKindSlot} extension. */
export interface SubjectKindMetadata extends SubjectKindRenderer {
  /** The qualified kind the extension renders, e.g. `catalog.system`. */
  kind: string;
}

/**
 * Notification subject kinds contributed by the plugins that emit them. A
 * metadata-only slot (nothing is rendered): the chips read `label` and `icon`.
 *
 * @example
 * // In the plugin that emits `catalog.system` subjects
 * const ext = extensionScope(pluginMetadata);
 * ext.metadata(SubjectKindSlot, {
 *   id: "subject-kind.system",
 *   metadata: { kind: `${pluginMetadata.pluginId}.system`, label: "System", icon: Server },
 * });
 */
export const SubjectKindSlot = createSlot<undefined, SubjectKindMetadata>(
  "notification.subject-kind",
);

/** Default renderer used for unknown / unregistered kinds. */
const FALLBACK_RENDERER: SubjectKindRenderer = {
  label: "Subject",
  icon: Box,
};

/**
 * The renderer for a kind among the contributed ones, falling back to a generic
 * chip when no plugin declared it (e.g., emitted by a plugin not loaded in this
 * frontend bundle). Pure, so it is testable without React.
 */
export function resolveSubjectKindRenderer({
  kinds,
  kind,
}: {
  kinds: readonly SubjectKindMetadata[];
  kind: string;
}): SubjectKindRenderer {
  return kinds.find((candidate) => candidate.kind === kind) ?? FALLBACK_RENDERER;
}

/** The renderer for a kind (re-renders when plugins load at runtime). */
export function useSubjectKindRenderer(kind: string): SubjectKindRenderer {
  const extensions = useSlotExtensions(SubjectKindSlot);
  return useMemo(
    () =>
      resolveSubjectKindRenderer({
        kinds: extensions.map((extension) => extension.metadata),
        kind,
      }),
    [extensions, kind],
  );
}
