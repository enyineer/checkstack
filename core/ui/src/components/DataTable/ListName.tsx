import * as React from "react";
import { Link } from "react-router";
import { cn, focusRing, linkClass, touchHitArea } from "../../utils";
import type { ListNameColumn } from "./list-columns";

/** A row's name with its description and badge, the same in table and card. */
export function ListName<TData>({
  column,
  row,
}: {
  column: ListNameColumn<TData>;
  row: TData;
}): React.ReactElement {
  const text = column.text(row);
  const to = column.to?.(row);
  const description = column.description?.(row);
  // Two lines at most, and a name without a single space still breaks.
  const nameClass = cn(
    "line-clamp-2 [overflow-wrap:anywhere]",
    column.identifier ? "font-mono text-xs" : "font-medium",
  );
  const idDisplay = column.identifier ? "" : undefined;
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-start gap-2">
        {to === undefined ? (
          <span
            title={text}
            data-id-display={idDisplay}
            className={cn(nameClass, "min-w-0 text-foreground")}
          >
            {text}
          </span>
        ) : (
          <Link
            to={to}
            title={text}
            data-id-display={idDisplay}
            className={cn(
              linkClass,
              "min-w-0 rounded-sm",
              focusRing,
              touchHitArea,
            )}
          >
            {/* Clamped in here: it cuts off what is outside, the hit area too. */}
            <span className={nameClass}>{text}</span>
          </Link>
        )}
        {column.badge && (
          // As tall as one line of the name, so a touch-sized button beside it does not push the row apart.
          <span className="flex h-5 shrink-0 items-center">{column.badge(row)}</span>
        )}
      </div>
      {description !== undefined && description !== null && description !== "" && (
        <div className="truncate text-xs text-muted-foreground">{description}</div>
      )}
    </div>
  );
}
