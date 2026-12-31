import * as React from "react";
import { cn } from "../../utils";
import { Checkbox } from "../Checkbox";
import { ClickableCard } from "../ClickableCard";
import { hasRowActions, RowActionCluster } from "../RowActions";
import { ListName } from "./ListName";
import { ListStatus } from "./ListStatus";
import { cardFacts, type ListColumns } from "./list-columns";

/**
 * One row as a card: the name on up to two lines, the status under it, up to
 * three facts, then one labeled button and "...". Built from the same column
 * slots as the table, so the two never say different things.
 */
export function ListCard<TData>({
  row,
  columns,
  selected,
  onSelectedChange,
  onRowClick,
}: {
  row: TData;
  columns: ListColumns<TData>;
  selected: boolean;
  /** Set when the row can be ticked. */
  onSelectedChange?: (selected: boolean) => void;
  onRowClick?: (row: TData) => void;
}): React.ReactElement {
  const name = columns.name.text(row);
  // A card has no column to keep aligned: a fact without a value is left out.
  const facts = cardFacts({ facts: columns.facts ?? [] })
    .map((fact) => ({ ...fact, content: fact.cell(row) }))
    .filter(({ content }) => content !== null && content !== undefined && content !== "" && content !== false);
  const actions = columns.actions?.(row);

  const surface = cn(
    "flex h-full min-w-0 flex-col gap-2 rounded-lg border bg-card p-3 text-sm text-card-foreground",
    selected ? "border-primary" : "border-border",
  );
  const content = (
    <>
      <div className="flex min-w-0 items-start gap-3">
        {onSelectedChange && (
          <span className="mt-0.5">
            <Checkbox
              checked={selected}
              onCheckedChange={onSelectedChange}
              aria-label={`Select ${name}`}
            />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <ListName column={columns.name} row={row} />
          {columns.status && <ListStatus column={columns.status} row={row} />}
        </div>
      </div>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {facts.map((fact) => (
            <React.Fragment key={fact.id}>
              <dt className="text-muted-foreground">{fact.header}</dt>
              <dd
                className={cn(
                  "m-0 min-w-0 [overflow-wrap:anywhere]",
                  fact.numeric && "tabular-nums",
                )}
              >
                {fact.content}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {hasRowActions(actions) && (
        // Controls decide themselves whether they show: no strip around nothing.
        <div className="mt-auto border-t border-border pt-2 [&:has(>:empty)]:hidden">
          <RowActionCluster set={actions} name={name} labeled />
        </div>
      )}
    </>
  );

  return onRowClick ? (
    <ClickableCard ariaLabel={`Open ${name}`} onActivate={() => onRowClick(row)} className={surface}>
      {content}
    </ClickableCard>
  ) : (
    <div className={surface}>{content}</div>
  );
}
