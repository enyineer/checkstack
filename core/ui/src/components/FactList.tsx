import type { CSSProperties, ReactNode } from "react";
import { cn } from "../utils";

export interface Fact {
  /** The term. A string or any node (an icon plus a name). */
  label: ReactNode;
  value: ReactNode;
  /**
   * A stable key when `label` is not a string (or two facts share a label).
   * Defaults to the label for a string label, else the position.
   */
  key?: string;
}

export interface FactListProps {
  facts: ReadonlyArray<Fact | null | undefined | false>;
  /** `md` (default) = `text-sm`; `sm` = `text-xs` for dense side panels. */
  size?: "sm" | "md";
  /**
   * `inline` (default): the label sits left of its value in one two-column
   * grid. `stacked`: the label sits above its value, the layout of a stat or
   * settings block; combine with `columns` for a grid of them.
   */
  layout?: "inline" | "stacked";
  /** Stacked layout only: facts per row from the `sm` breakpoint up (default 1). */
  columns?: 1 | 2 | 3 | 4;
  /** Hairline between rows (a settings-style list). */
  divided?: boolean;
  /** Render every value in the mono face (ids, hosts, versions, hashes). */
  mono?: boolean;
  /**
   * Inline layout only: a fixed label column width, a CSS length ("10rem"). From
   * `10rem` up a phone has no room left for the value: the label goes above it.
   */
  labelWidth?: string;
  className?: string;
}

const COLUMNS_CLASS: Record<1 | 2 | 3 | 4, string> = {
  1: "",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-2 lg:grid-cols-4",
};

/** Widths in rem that take half a phone's row or more. */
const WIDE_LABEL_REM = 10;

function isWideLabel(labelWidth: string | undefined): boolean {
  const rem = /^([\d.]+)rem$/.exec(labelWidth ?? "")?.[1];
  return rem !== undefined && Number(rem) >= WIDE_LABEL_REM;
}

/**
 * A compact label/value list (`<dl>`). Falsy entries are skipped, so optional
 * facts read `cond && { label, value }`. An inner list, not a card: it carries
 * no background and works on any surface (wrap it in a `Card` or `Panel` when
 * it needs a box). This is the ONE shape for label/value pairs; do not
 * hand-write a `<dl>` (guard: `raw-dl`).
 */
export function FactList({
  facts,
  size = "md",
  layout = "inline",
  columns = 1,
  divided = false,
  mono = false,
  labelWidth,
  className,
}: FactListProps) {
  const shown = facts.flatMap((fact) => (fact ? [fact] : []));
  const stacked = layout === "stacked";
  const wide = isWideLabel(labelWidth);
  const textClass = size === "sm" ? "text-xs" : "text-sm";
  return (
    <dl
      className={cn(
        "grid",
        textClass,
        stacked
          ? cn("grid-cols-1 gap-x-6 gap-y-3", COLUMNS_CLASS[columns])
          : cn(
              "gap-x-4",
              labelWidth
                ? wide
                  ? "grid-cols-1 sm:grid-cols-[minmax(0,var(--fact-label))_minmax(0,1fr)]"
                  : "grid-cols-[minmax(0,var(--fact-label))_minmax(0,1fr)]"
                : "grid-cols-[minmax(0,auto)_minmax(0,1fr)]",
              divided ? "gap-y-0" : "gap-y-1",
            ),
        className,
      )}
      style={
        !stacked && labelWidth
          ? ({ "--fact-label": labelWidth } as CSSProperties)
          : undefined
      }
    >
      {shown.map((fact, index) => (
        <div
          key={fact.key ?? (typeof fact.label === "string" ? fact.label : index)}
          className={cn(
            stacked ? "min-w-0" : "contents",
            divided && !stacked && "[&>dd]:border-t [&>dd]:border-border [&>dt]:border-t [&>dt]:border-border",
            divided && !stacked && index === 0 && "[&>dd]:border-t-0 [&>dt]:border-t-0",
            // One row per fact on a phone: no line between a label and its value.
            wide && !stacked && "max-sm:[&>dd]:border-t-0 max-sm:[&>dd]:pt-0",
          )}
        >
          <dt
            className={cn(
              "text-muted-foreground",
              divided && !stacked && "py-1.5",
              stacked && "text-xs",
            )}
          >
            {fact.label}
          </dt>
          <dd
            className={cn(
              "min-w-0 break-words",
              mono && "font-mono",
              divided && !stacked && "py-1.5",
              stacked && "mt-0.5",
            )}
          >
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
