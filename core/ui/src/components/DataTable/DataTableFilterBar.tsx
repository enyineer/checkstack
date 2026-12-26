import * as React from "react";
import { X } from "lucide-react";
import { midSentence } from "@checkstack/common/host";
import { cn } from "../../utils";
import { Button } from "../Button";
import { SearchInput } from "../SearchInput";
import { SegmentedControl, type SegmentedControlOption } from "../SegmentedControl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../Select";
import { FacetSearch } from "./FacetSearch";
import { listCount } from "./helpers";
import type { ListNoun } from "./list-columns";
import { statusKindStyles } from "../status/status-styles";
import {
  ANY_FACET_VALUE,
  activeNarrowing,
  clearNarrowingLabel,
  selectedFacetValue,
  withFacetValue,
  withQuery,
  type DataTableFacetControl,
  type DataTableFilterState,
} from "./facets.logic";

/** "Any severity": the option of a filter that filters nothing. */
const anyOption = (facet: DataTableFacetControl) => `Any ${midSentence({ text: facet.label })}`;
/** The accessible name of a filter. */
const filterName = (facet: DataTableFacetControl) =>
  `Filter by ${midSentence({ text: facet.label })}`;

/**
 * Which part of a list is shown ("Open", "Closed", "All"). Unlike a filter it
 * always has a value, may load other rows, and is not cleared by "Clear
 * filters".
 */
export interface ListView<TView extends string> {
  /** Accessible name of the switch: "Which problems to show". */
  ariaLabel: string;
  /** Each option may carry a `count`. */
  options: readonly SegmentedControlOption<TView>[];
  value: TView;
  onValueChange: (view: TView) => void;
}

/**
 * The view switch + search box + facet selects + Clear affordance shown above a
 * {@link DataTable}.
 *
 * This is the extraction of `CatalogBrowseToolbar` and `HealthCheckListToolbar`,
 * which were the same component written twice - the second one's comments even
 * said so ("Mirrors the catalog browse toolbar layout", "Same convention as
 * `CatalogBrowseToolbar`"). Their shared layout is preserved verbatim so the
 * migrated pages look unchanged: stacked on mobile, a wrapping row from `md`.
 *
 * Exported in its own right for the list surfaces that are NOT tables (the
 * catalog browse grid, a card list) so they filter identically to one.
 *
 * Takes {@link DataTableFacetControl}s rather than full facets: rendering a
 * control needs no row accessor, so a surface whose matching the facet model
 * cannot express (multi-valued, or across two row types - see the catalog) is
 * not shut out of the shared bar. A `DataTable`'s facets satisfy this too.
 */
export function DataTableFilterBar<TView extends string = string>({
  view,
  filters,
  onFiltersChange,
  facets,
  searchable = true,
  noun,
  count,
  onClear,
  className,
  children,
}: {
  /** The view switch; always the first control of the row. */
  view?: ListView<TView>;
  filters: DataTableFilterState;
  onFiltersChange: (next: DataTableFilterState) => void;
  facets: ReadonlyArray<DataTableFacetControl>;
  /** Hide the search box for a facet-only bar. */
  searchable?: boolean;
  /** What the list holds; the search box says "Search {plural}". */
  noun: ListNoun;
  /** How many rows are shown of how many, written at the end of the bar. */
  count?: { shown: number; total: number; noun?: ListNoun };
  /**
   * Reset handler for the Clear button, which appears only while a filter is
   * set and names what it clears ("Clear search and filters"). Omit to suppress the button entirely (a surface that
   * offers its own reset).
   */
  onClear?: () => void;
  className?: string;
  /** Extra controls (a date range, a density toggle) appended to the row. */
  children?: React.ReactNode;
}): React.ReactElement {
  const active = activeNarrowing({ state: filters });
  const reasonId = React.useId();

  return (
    <div
      className={cn(
        "flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center",
        className,
      )}
    >
      {view && (
        <SegmentedControl
          size="sm"
          ariaLabel={view.ariaLabel}
          options={view.options}
          value={view.value}
          onValueChange={view.onValueChange}
        />
      )}

      {searchable && (
        <SearchInput
          value={filters.query}
          onValueChange={(query) => onFiltersChange(withQuery(filters, query))}
          what={noun.plural}
          className="w-full md:w-64"
        />
      )}

      {facets.map((facet) =>
        facet.kind === "pills" ? (
          <FacetPills
            key={facet.id}
            facet={facet}
            selected={selectedFacetValue(filters, facet.id)}
            onSelect={(value) =>
              onFiltersChange(withFacetValue(filters, facet.id, value))
            }
          />
        ) : facet.kind === "search" ? (
          <FacetSearch
            key={facet.id}
            name={filterName(facet)}
            any={{ value: ANY_FACET_VALUE, label: anyOption(facet) }}
            options={facet.options}
            selected={selectedFacetValue(filters, facet.id)}
            onSelect={(value) =>
              onFiltersChange(withFacetValue(filters, facet.id, value))
            }
            disabled={facet.disabled}
            className={facet.triggerClassName}
          />
        ) : (
          <Select
            key={facet.id}
            value={selectedFacetValue(filters, facet.id)}
            onValueChange={(value) =>
              onFiltersChange(withFacetValue(filters, facet.id, value))
            }
            disabled={facet.disabled}
          >
            <SelectTrigger
              className={cn("w-full md:w-44", facet.triggerClassName)}
              aria-label={filterName(facet)}
              aria-describedby={
                facet.disabled && facet.disabledReason ? `${reasonId}-${facet.id}` : undefined
              }
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {/* Named rather than blank, so the unconstrained state is
                  something you can read and deliberately return to. */}
              <SelectItem value={ANY_FACET_VALUE}>
                {anyOption(facet)}
              </SelectItem>
              {facet.options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ),
      )}

      {/* Written out: a disabled control shows no tooltip, and a phone has none. */}
      {facets.map((facet) =>
        facet.disabled && facet.disabledReason ? (
          <span
            key={`${facet.id}-reason`}
            id={`${reasonId}-${facet.id}`}
            className="text-xs text-muted-foreground"
          >
            {facet.disabledReason}
          </span>
        ) : null,
      )}

      {children}

      {count && (
        <span
          aria-live="polite"
          className="text-sm tabular-nums text-muted-foreground md:order-last md:ml-auto"
        >
          {listCount({ ...count, noun: count.noun ?? noun })}
        </span>
      )}

      {/* A search alone is cleared by the X in its box. */}
      {onClear && active.filters && (
        <Button variant="ghost" size="sm" onClick={onClear}>
          <X className="size-4" />
          {clearNarrowingLabel(active)}
        </Button>
      )}
    </div>
  );
}

/**
 * The `kind: "pills"` rendering: a segmented row where every option is visible
 * and one click away, led by the unconstrained option.
 *
 * `aria-pressed` is what makes the group announce its state - the hand-rolled
 * pill groups this replaces were split on whether to set it, and two shipped
 * without it, leaving screen-reader users no way to tell which filter was live.
 */
function FacetPills({
  facet,
  selected,
  onSelect,
}: {
  facet: DataTableFacetControl;
  selected: string;
  onSelect: (value: string) => void;
}): React.ReactElement {
  const options = [
    { value: ANY_FACET_VALUE, label: anyOption(facet) },
    ...facet.options,
  ];

  return (
    <div
      className="flex max-w-full flex-wrap items-center gap-1 rounded-md border border-border bg-surface-inset p-0.5"
      role="group"
      aria-label={filterName(facet)}
    >
      {options.map((option) => {
        const active = option.value === selected;
        // A selected option that names a status wears that status's hue; every
        // other selection is neutral. Applied only when SELECTED, so an idle
        // group stays a quiet row of buttons rather than a traffic light.
        const toned =
          active && option.status
            ? statusKindStyles[option.status]
            : undefined;
        return (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={active && !toned ? "secondary" : "ghost"}
            aria-pressed={active}
            disabled={facet.disabled}
            onClick={() => onSelect(option.value)}
            // Every pill carries a 1px border: the selected `secondary` pill
            // has a visible one, so an unselected `ghost` pill gets a
            // transparent one of the same width. Without it selecting a pill
            // widens it by 2px and the row shifts.
            className={cn(
              "h-7 border px-2 text-xs",
              !(active && !toned) && "border-transparent",
              toned?.text,
            )}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}
