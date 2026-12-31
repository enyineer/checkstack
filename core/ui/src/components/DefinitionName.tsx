import React from "react";
import { useDefinitionNameLookup, useText } from "@checkstack/frontend-api";
import type { StoredText, Text } from "@checkstack/common";
import { cn } from "../utils";
import { Skeleton } from "./Skeleton";
import { Tooltip } from "./Tooltip";

/** One id to name; `saved` is the label stored when the thing was written (it wins). */
export interface DefinitionNameInput {
  id: string;
  saved?: Text | StoredText | null;
}

export interface DefinitionLabel {
  /** True while the lookup runs: render a skeleton, never "Unknown". */
  loading: boolean;
  /** The text to show ("" while loading). */
  label: string;
  /** False for "Unknown {noun}" (the id no longer exists). */
  known: boolean;
}

/**
 * Display names of many ids of ONE namespace (a collector, a strategy, a
 * problem kind, ...). Resolution order: stored label, then the owning
 * plugin's registry, then "Unknown {noun}" (numbered when several distinct
 * ids are unknown). One deduplicated lookup per namespace, never per row.
 * The `namespace` must stay constant for the life of the calling component.
 */
export function useDefinitionNames({
  namespace,
  items,
}: {
  namespace: string;
  items: DefinitionNameInput[];
}): DefinitionLabel[] {
  const t = useText();
  const resolved = useDefinitionNameLookup({ namespace, requests: items });
  return resolved.map((entry) =>
    entry.loading
      ? { loading: true, label: "", known: true }
      : { loading: false, label: t(entry.name), known: entry.known },
  );
}

/** {@link useDefinitionNames} for one id. */
export function useDefinitionName({
  namespace,
  id,
  saved,
}: {
  namespace: string;
  id: string;
  saved?: Text | StoredText | null;
}): DefinitionLabel {
  return useDefinitionNames({ namespace, items: [{ id, saved }] })[0]!;
}

export interface DefinitionNameProps {
  /** The kind of id: "collector", "problemKind", ... (registered by the owning plugin). */
  namespace: string;
  /** The plugin-defined id. Never shown except in the hover tooltip. */
  id: string;
  /** The label stored when the thing was written; wins over the registry. */
  saved?: Text | StoredText | null;
  className?: string;
}

/**
 * The name of a plugin-defined id. A skeleton while loading, the display name
 * when known, "Unknown {noun}" only for an id that no longer exists. The raw id
 * is available ONLY as a hover tooltip, for power users.
 */
export const DefinitionName: React.FC<DefinitionNameProps> = ({
  namespace,
  id,
  saved,
  className,
}) => {
  const { loading, label, known } = useDefinitionName({ namespace, id, saved });
  if (loading) {
    return <Skeleton variant="text" className={cn("inline-block h-4 w-24 align-middle", className)} />;
  }
  return (
    <Tooltip content={id}>
      <span
        tabIndex={0}
        className={cn(!known && "italic text-muted-foreground", className)}
        data-definition-name={namespace}
      >
        {label}
      </span>
    </Tooltip>
  );
};
DefinitionName.displayName = "DefinitionName";
