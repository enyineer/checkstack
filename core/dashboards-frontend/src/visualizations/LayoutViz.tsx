import React from "react";
import type { VisualizationProps } from "@checkstack/dashboards-common";
import { cn } from "@checkstack/ui";
import {
  DividerOptionsSchema,
  SectionOptionsSchema,
  parseOptions,
} from "../lib/viz-options";

const HEADING_SIZE = {
  sm: "text-sm",
  md: "text-base @md:text-lg",
  lg: "text-lg @md:text-2xl",
} as const;

/**
 * A section header: the panel title as a heading, its description as a
 * subtitle, and an optional rule. Sits at the bottom of its cell so it reads
 * as the label of the row below. Chromeless (no card).
 */
export const SectionViz: React.FC<VisualizationProps> = ({
  options,
  title,
  description,
}) => {
  const o = parseOptions({ schema: SectionOptionsSchema, options });
  const centered = o.align === "center";
  return (
    <div
      className={cn(
        "flex h-full w-full flex-col justify-end gap-0.5 pb-1 @container",
        centered && "items-center text-center",
      )}
    >
      {title && (
        <h2
          className={cn(
            "max-w-full truncate font-semibold tracking-tight text-foreground",
            HEADING_SIZE[o.size],
          )}
          title={title}
        >
          {title}
        </h2>
      )}
      {description && (
        <p className="line-clamp-2 max-w-full text-xs text-muted-foreground @md:text-sm">
          {description}
        </p>
      )}
      {o.rule && <div className="mt-1.5 h-px w-full shrink-0 bg-border" />}
    </div>
  );
};

const LINE_STYLE = {
  solid: "border-solid",
  dashed: "border-dashed",
  dotted: "border-dotted",
} as const;

/**
 * A horizontal divider, optionally labelled with the panel title in the
 * middle. Chromeless (no card).
 */
export const DividerViz: React.FC<VisualizationProps> = ({
  options,
  title,
}) => {
  const o = parseOptions({ schema: DividerOptionsSchema, options });
  const line = cn(
    "min-w-4 flex-1 border-t",
    LINE_STYLE[o.style],
    o.tone === "accent" ? "border-primary/60" : "border-border",
  );
  return (
    <div
      className="flex h-full w-full items-center gap-3"
      role="separator"
      aria-label={title || undefined}
    >
      <div className={line} />
      {title && (
        <span className="max-w-[60%] shrink truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {title}
        </span>
      )}
      {title && <div className={line} />}
    </div>
  );
};
