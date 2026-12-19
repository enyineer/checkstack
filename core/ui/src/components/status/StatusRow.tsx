import * as React from "react";
import type { StatusKind } from "@checkstack/common";
import { cn } from "../../utils";
import { StatusGlyph } from "./StatusGlyph";

export interface StatusRowProps {
  /** Status glyph in front of the label. Omit for a row without a status. */
  status?: StatusKind | null;
  /** The row's label (truncates). Pass a link for a navigable row. */
  label: React.ReactNode;
  /** Right-aligned mono meta, e.g. "degraded 41m" (see `statusMetaText`). */
  meta?: string;
  /** Tooltip with the full text of a truncated label. */
  title?: string;
  className?: string;
}

/**
 * A compact list row: status glyph, truncating label and a right-aligned mono
 * meta. Used by the system hub's rail (Depends on, Affected downstream, Recent
 * changes). Render inside a `<ul>` / `<ol>`. The glyph slot keeps its width
 * when a row has no status, so labels of mixed rows still line up.
 */
export const StatusRow: React.FC<StatusRowProps> = ({
  status,
  label,
  meta,
  title,
  className,
}) => (
  <li
    className={cn("flex min-w-0 items-center gap-2 text-sm", className)}
    title={title}
  >
    <span className="flex w-2 shrink-0 justify-center">
      {status ? <StatusGlyph status={status} size={8} /> : null}
    </span>
    <span className="min-w-0 flex-1 truncate text-foreground">{label}</span>
    {meta ? (
      <span className="numeric shrink-0 font-mono text-xs text-muted-foreground">
        {meta}
      </span>
    ) : null}
  </li>
);
