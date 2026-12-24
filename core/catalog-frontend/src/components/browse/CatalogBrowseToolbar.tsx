import React, { useMemo } from "react";
import {
  DataTableFilterBar,
  SegmentedControl,
  type DataTableFilterState,
  type ListNoun,
  type SegmentedControlOption,
} from "@checkstack/ui";
import { Rows3, Rows2 } from "lucide-react";
import type { Group } from "@checkstack/catalog-common";
import type { Density } from "./browseState.logic";
import { buildCatalogFacets } from "./catalogFacets.logic";

const DENSITY_OPTIONS: readonly SegmentedControlOption<Density>[] = [
  { value: "comfortable", label: "Comfortable", icon: <Rows3 className="h-4 w-4" aria-hidden /> },
  { value: "compact", label: "Compact", icon: <Rows2 className="h-4 w-4" aria-hidden /> },
];

/** What the search field of each subject looks through. */
const SUBJECT_NOUN: Record<
  NonNullable<CatalogBrowseToolbarProps["subject"]>,
  ListNoun
> = {
  systems: { singular: "system", plural: "systems and groups" },
  groups: { singular: "group", plural: "groups" },
  environments: { singular: "environment", plural: "environments" },
};

/** The search also finds groups, the count is of the rows alone. */
const COUNT_NOUN = {
  ...SUBJECT_NOUN,
  systems: { singular: "system", plural: "systems" },
};

export interface CatalogBrowseToolbarProps {
  /** Live filter state (drives the controls; typing must feel instant). */
  filters: DataTableFilterState;
  onFiltersChange: (next: DataTableFilterState) => void;
  /** Leave it out while the list says "No systems match", which has the button. */
  onClear?: () => void;
  /** Groups offered by the group control. */
  groups: Group[];
  /** `key=value` tokens offered by the tag control (empty hides it). */
  tagOptions: string[];
  /** `true` once the health slot is filled; disables the control otherwise. */
  healthEnabled?: boolean;
  /**
   * Density control. Optional: surfaces that render density-aware rows (browse)
   * pass both; surfaces whose rows are not density-aware (the management lists)
   * omit them, hiding the toggle rather than showing a dead control.
   */
  density?: Density;
  onDensityChange?: (density: Density) => void;
  /**
   * What the list under the toolbar contains. Groups and environments are
   * searched by name only: group, health and tag facets describe systems and
   * would be meaningless (or empty) there.
   */
  subject?: "systems" | "groups" | "environments";
  /** How many entries of `subject` the filters leave, of how many. */
  count?: { shown: number; total: number };
  /** Further controls of the list's look, after the row height. */
  children?: React.ReactNode;
}

/**
 * Shared browse/manage toolbar: the standard `DataTableFilterBar` (search +
 * group/health/tag facets + Clear) with the catalog's density toggle in its
 * `children` slot.
 *
 * Density rides in the bar rather than beside it because that is where it has
 * always sat visually — but it goes through `children`, not `facets`, because
 * it narrows NOTHING: it changes how surviving rows are drawn. Modeling it as
 * a facet would put it behind Clear and count it as an active filter, so
 * "clear filters" would silently reset the reader's row height too.
 *
 * Pure controlled component — all state is lifted to the page via
 * `useCatalogBrowseState`, since one toolbar drives the browse grid on one page
 * and all three management tabs on the other.
 */
export const CatalogBrowseToolbar: React.FC<CatalogBrowseToolbarProps> = ({
  filters,
  onFiltersChange,
  onClear,
  groups,
  tagOptions,
  healthEnabled = false,
  density,
  onDensityChange,
  subject = "systems",
  count,
  children,
}) => {
  const facets = useMemo(
    () => buildCatalogFacets({ groups, tagOptions, healthEnabled }),
    [groups, tagOptions, healthEnabled],
  );

  return (
    <DataTableFilterBar
      filters={filters}
      onFiltersChange={onFiltersChange}
      onClear={onClear}
      facets={subject === "systems" ? facets : []}
      noun={SUBJECT_NOUN[subject]}
      count={count && { ...count, noun: COUNT_NOUN[subject] }}
    >
      {density !== undefined && onDensityChange && (
        <SegmentedControl
          ariaLabel="Row height"
          options={DENSITY_OPTIONS}
          value={density}
          onValueChange={onDensityChange}
        />
      )}
      {children}
    </DataTableFilterBar>
  );
};
