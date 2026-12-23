import * as React from "react";
import { Link } from "react-router";
import { cn, focusRing, touchHitArea } from "../../utils";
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
  const nameClass = "line-clamp-2 font-medium [overflow-wrap:anywhere]";
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-start gap-2">
        {to === undefined ? (
          <span title={text} className={cn(nameClass, "min-w-0 text-foreground")}>
            {text}
          </span>
        ) : (
          <Link
            to={to}
            title={text}
            className={cn(
              "min-w-0 rounded-sm text-link underline underline-offset-2 hover:decoration-2",
              focusRing,
              touchHitArea,
            )}
          >
            {/* Clamped in here: it cuts off what is outside, the hit area too. */}
            <span className={nameClass}>{text}</span>
          </Link>
        )}
        {column.badge && <span className="shrink-0">{column.badge(row)}</span>}
      </div>
      {description !== undefined && description !== null && description !== "" && (
        <div className="truncate text-xs text-muted-foreground">{description}</div>
      )}
    </div>
  );
}
