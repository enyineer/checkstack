import { useMemo } from "react";
import { Box } from "lucide-react";
import { useSlotExtensions } from "@checkstack/frontend-api";
import {
  SubjectKindSlot,
  type SubjectKindMetadata,
  type SubjectKindRenderer,
} from "@checkstack/notification-common";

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
  return (
    kinds.find((candidate) => candidate.kind === kind) ?? FALLBACK_RENDERER
  );
}

/** The renderer for a kind (re-renders when plugins load at runtime). */
export function useSubjectKindRenderer(kind: string): SubjectKindRenderer {
  const extensions = useSlotExtensions(SubjectKindSlot);
  return useMemo(
    () =>
      resolveSubjectKindRenderer({
        kinds: extensions.flatMap((extension) =>
          extension.metadata ? [extension.metadata] : [],
        ),
        kind,
      }),
    [extensions, kind],
  );
}
