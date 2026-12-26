import * as React from "react";
import { NO_TEAM_LABEL } from "@checkstack/common";
import type { StatusOrNeutral } from "@checkstack/common";
import { NoValue } from "../NoValue";
import type { DateInput } from "../../formatting";
import { DateTimeText, type DateTimeTextMode } from "../DateTimeText";
import type { RowActionSet } from "../RowActions";
import type { DataTableColumnFilter } from "./facets.logic";
import type { SortValue } from "./helpers";
import type { ColumnPriority } from "./table-layout.logic";

/**
 * A width as data, so the table can tell what fits before it draws anything. It
 * is the least the column gets; a longer word or badge still makes it wider.
 */
export type ColumnWidth = `${number}rem`;

/** What a list is about, in the plural as people say it ("system", "systems"). */
export interface ListNoun {
  singular: string;
  /** Written out, never built by adding an "s". */
  plural: string;
}

/**
 * The name of a row: the first column people read and the title of its card. It
 * is always headed "Name".
 */
export interface ListNameColumn<TData> {
  /** Column id, for a saved sort. Default `name`. */
  id?: string;
  /**
   * Whose name it is, for rows without a name of their own: a run shows the
   * automation it belongs to, so its column is headed "Automation". Leave it
   * out when it is the name of the row itself.
   */
  nameOf?: string;
  /**
   * The name as plain text. It is the title (two lines at most), what the
   * search and the sort use, and what a screen reader hears after "Edit".
   */
  text: (row: TData) => string;
  /** The name is an identifier (a cache key), not a title: it is set in monospace. */
  identifier?: boolean;
  /** Where the name leads. Omit it when the row opens in place (`onRowClick`). */
  to?: (row: TData) => string | undefined;
  /** One muted line under the name. */
  description?: (row: TData) => React.ReactNode;
  /** What the search finds besides the name: the description, an email address. */
  searchValue?: (row: TData) => string | null | undefined;
  /** A small mark behind the name: a severity, "Managed in Git". */
  badge?: (row: TData) => React.ReactNode;
  /** The least width of the column. Default 16rem. */
  width?: ColumnWidth;
}

/**
 * The status of a row: the first column, always headed "Status", and the line
 * under the name on a card.
 */
export type ListStatusColumn<TData> = DataTableColumnFilter<TData> & {
  /** Column id, for a saved sort or filter. Default `status`. */
  id?: string;
  /** Sort by how bad it is, not by the word. */
  sortValue?: (row: TData) => SortValue;
  /** Default 8rem. */
  width?: ColumnWidth;
} & (
    | {
        /** The status glyph and its word. */
        value: (row: TData) => { status: StatusOrNeutral; word: string };
        cell?: never;
      }
    | {
        /** Something of your own, such as badges from other plugins. */
        cell: (row: TData) => React.ReactNode;
        value?: never;
      }
  );

/** Any other column. */
export interface ListFactColumn<TData> extends DataTableColumnFilter<TData> {
  /** Stable, unique id. Also the URL parameter of its filter. */
  id: string;
  /** Plain text: it is the column heading and the label on the card. */
  header: string;
  cell: (row: TData) => React.ReactNode;
  /**
   * What happens when the table gets narrow: `low` columns disappear first,
   * then `medium` ones. A `high` column stays; when it no longer fits, the
   * list becomes cards.
   */
  priority: ColumnPriority;
  /** Show it on the card as "label: value". A card holds the first three. */
  card: boolean;
  /** Default 8rem. */
  width?: ColumnWidth;
  /** Right-aligned, equal-width digits. */
  numeric?: boolean;
  sortValue?: (row: TData) => SortValue;
  searchValue?: (row: TData) => string;
}

/**
 * The columns of a list, by what they are. The table puts them in order
 * (status, name, facts, actions) and builds the card from the same slots, so a
 * list cannot be written without a name or with a card that differs from it.
 */
export interface ListColumns<TData> {
  name: ListNameColumn<TData>;
  status?: ListStatusColumn<TData>;
  /** In reading order: what it belongs to, the owning team, the time. */
  facts?: readonly ListFactColumn<TData>[];
  /**
   * What can be done with a row: `primary` is an icon in the table and a
   * labeled button on the card, `more` is the "..." menu. Return nothing for a
   * row the reader may not change; the column disappears when no row has any.
   */
  actions?: (row: TData) => RowActionSet | undefined;
}

/** How many facts a card shows. */
export const CARD_FACT_LIMIT = 3;

/** The facts on the card, in column order. */
export function cardFacts<TData>({
  facts,
}: {
  facts: readonly ListFactColumn<TData>[];
}): ListFactColumn<TData>[] {
  return facts.filter((fact) => fact.card).slice(0, CARD_FACT_LIMIT);
}

/** What a ready-made column lets you change. */
type FactOverrides<TData> = Partial<
  Pick<ListFactColumn<TData>, "id" | "priority" | "card" | "width">
>;

/**
 * The owning teams of a row, called "Owning team" everywhere. It is one of the
 * first columns to go when space gets short.
 */
export function teamColumn<TData>({
  teams,
  ...overrides
}: {
  /** Team names. */
  teams: (row: TData) => readonly string[];
} & FactOverrides<TData>): ListFactColumn<TData> {
  const names = (row: TData) => teams(row).join(", ");
  return {
    id: "team",
    header: "Owning team",
    priority: "low",
    card: true,
    width: "10rem",
    sortValue: (row) => names(row) || undefined,
    searchValue: names,
    cell: (row) =>
      names(row) ? (
        <span className="line-clamp-2" title={names(row)}>
          {names(row)}
        </span>
      ) : (
        <span className="text-muted-foreground">{NO_TEAM_LABEL}</span>
      ),
    ...overrides,
  };
}

/** How many systems a cell names before it only counts them. */
const SYSTEM_NAMES_SHOWN = 2;

/** "Auth, Billing, +3 more": the affected systems of a row, short enough for its column. */
export function shortSystemNames({ names }: { names: readonly string[] }): string {
  const more = names.length - SYSTEM_NAMES_SHOWN;
  return more > 0
    ? [...names.slice(0, SYSTEM_NAMES_SHOWN), `+${more} more`].join(", ")
    : names.join(", ");
}

/**
 * The systems something affects, called "Systems" everywhere: the first two by
 * name, the rest as a number. All of them are in the tooltip, and the search
 * finds each one.
 */
export function systemsColumn<TData>({
  names,
  ...overrides
}: {
  /** The names of all systems of the row. */
  names: (row: TData) => readonly string[];
} & FactOverrides<TData>): ListFactColumn<TData> {
  return {
    id: "systems",
    header: "Systems",
    priority: "medium",
    card: true,
    width: "14rem",
    searchValue: (row) => names(row).join(" "),
    cell: (row) =>
      names(row).length > 0 ? (
        <span
          className="line-clamp-2 text-muted-foreground [overflow-wrap:anywhere]"
          title={names(row).join(", ")}
        >
          {shortSystemNames({ names: names(row) })}
        </span>
      ) : (
        <NoValue word="No systems" />
      ),
    ...overrides,
  };
}

/** A point in time. The header says what happened: "Started", "Last run". */
export function timeColumn<TData>({
  value,
  empty = "Never",
  mode = "relative",
  ...column
}: {
  id: string;
  header: string;
  value: (row: TData) => DateInput | null | undefined;
  /** Shown without a time. Default "Never". */
  empty?: string;
  mode?: DateTimeTextMode;
} & FactOverrides<TData>): ListFactColumn<TData> {
  return {
    priority: "medium",
    card: true,
    width: "8rem",
    sortValue: (row) => {
      const at = value(row);
      return at === null || at === undefined ? undefined : new Date(at).getTime();
    },
    cell: (row) => {
      const at = value(row);
      return at === null || at === undefined ? (
        <NoValue word={empty} />
      ) : (
        <DateTimeText value={at} mode={mode} className="text-muted-foreground" />
      );
    },
    ...column,
  };
}
