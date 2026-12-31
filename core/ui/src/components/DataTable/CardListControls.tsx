import * as React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "../Button";
import { Checkbox } from "../Checkbox";
import { Label } from "../Label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../Select";

/** The order of the rows; `undefined` is the order they came in. */
export type ListSort = { columnId: string; descending: boolean } | undefined;

const NO_SORT = "none";

/**
 * What a table offers in its header and cards have no place for: "select all"
 * and the sort order.
 */
export function CardListControls({
  sortOptions,
  sort,
  onSortChange,
  selectAll,
}: {
  sortOptions: readonly { id: string; label: string }[];
  sort: ListSort;
  onSortChange: (sort: ListSort) => void;
  selectAll?: { checked: boolean; onChange: (checked: boolean) => void };
}): React.ReactElement | null {
  if (sortOptions.length === 0 && !selectAll) return null;
  const Direction = sort?.descending ? ArrowDown : ArrowUp;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {selectAll ? (
        <Label className="flex items-center gap-2 text-sm font-normal text-muted-foreground">
          <Checkbox checked={selectAll.checked} onCheckedChange={selectAll.onChange} />
          Select all
        </Label>
      ) : (
        <span />
      )}
      {sortOptions.length > 0 && (
        <div className="flex min-w-0 items-center gap-1">
          <Select
            value={sort?.columnId ?? NO_SORT}
            onValueChange={(columnId) =>
              onSortChange(
                columnId === NO_SORT
                  ? undefined
                  : { columnId, descending: sort?.descending ?? false },
              )
            }
          >
            <SelectTrigger controlSize="sm" className="w-44 max-w-full text-xs" aria-label="Sort by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_SORT}>Default order</SelectItem>
              {sortOptions.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {`Sort: ${option.label}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {sort && (
            <Button
              variant="ghost"
              size="sm"
              className="w-7 p-0"
              aria-label={sort.descending ? "Sort ascending" : "Sort descending"}
              onClick={() => onSortChange({ ...sort, descending: !sort.descending })}
            >
              <Direction className="size-3.5" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
