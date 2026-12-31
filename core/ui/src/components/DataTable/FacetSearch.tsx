import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn, controlHeightFor, focusRing, touchTargetHeight } from "../../utils";
import { Input } from "../Input";
import { Popover, PopoverContent, PopoverTrigger } from "../Popover";
import { selectTriggerClass } from "../Select";
import type { DataTableFacetOption } from "./facets.logic";

/** The options whose label holds every word of the search. */
export function matchingOptions({
  options,
  query,
}: {
  options: readonly DataTableFacetOption[];
  query: string;
}): DataTableFacetOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return options.filter((option) => {
    const label = option.label.toLowerCase();
    return words.every((word) => label.includes(word));
  });
}

/**
 * The `kind: "search"` rendering of a filter: the select's trigger, opening a
 * list with a search field on top. The field owns the keyboard (Up, Down,
 * Enter, Escape); the list follows through `aria-activedescendant`.
 */
export function FacetSearch({
  name,
  any,
  options,
  selected,
  onSelect,
  disabled,
  className,
}: {
  /** Accessible name: "Filter by type". */
  name: string;
  /** The option that filters nothing ("Any type"); always listed first. */
  any: DataTableFacetOption;
  options: readonly DataTableFacetOption[];
  selected: string;
  onSelect: (value: string) => void;
  disabled?: boolean;
  className?: string;
}): React.ReactElement {
  const listId = React.useId();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const found = matchingOptions({ options, query });
  // Searching for "any" finds nothing useful: the way back shows on its own.
  const shown = query.trim() === "" ? [any, ...found] : found;
  const current = [any, ...options].find((option) => option.value === selected);

  const change = (next: boolean) => {
    setOpen(next);
    setQuery("");
    setActive(0);
  };
  const pick = (value: string) => {
    onSelect(value);
    change(false);
  };
  const moveTo = (index: number) => {
    setActive(index);
    document.querySelector(`#${CSS.escape(`${listId}-${index}`)}`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${name}: ${current?.label ?? "Not in the list"}`}
          className={cn(focusRing, controlHeightFor({}), selectTriggerClass, "w-full md:w-44", className)}
        >
          <span className="truncate">{current?.label ?? "Not in the list"}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-2rem)] bg-card p-1">
        <Input
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
          aria-label={name}
          autoComplete="off"
          placeholder="Type to search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              moveTo(Math.min(active + 1, Math.max(shown.length - 1, 0)));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              moveTo(Math.max(active - 1, 0));
            } else if (event.key === "Enter" && shown[active]) {
              event.preventDefault();
              pick(shown[active].value);
            }
          }}
        />
        <ul id={listId} role="listbox" aria-label={name} className="mt-1 max-h-64 overflow-y-auto">
          {shown.map((option, index) => (
            // clickable-ok: listbox option driven by the combobox input (aria-activedescendant); the input owns the keyboard
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === selected}
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(option.value)}
              onMouseMove={() => setActive(index)}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm",
                touchTargetHeight,
                index === active && "bg-hover",
              )}
            >
              <span className="min-w-0 break-words">{option.label}</span>
              {option.value === selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
            </li>
          ))}
        </ul>
        {shown.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">Nothing matches “{query}”.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}
