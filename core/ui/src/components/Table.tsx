import { createRegisteredContext } from "../utils/registered-context";
import * as React from "react";
import { cn, focusRing } from "../utils";
import { TableScroller } from "./TableScroller";

export type TableDensity = "default" | "compact";

const TableDensityContext = createRegisteredContext<TableDensity>(
  "ui.TableDensityContext",
  "default",
);

/**
 * A table. It scrolls sideways inside a {@link TableScroller} when it is wider
 * than its column (sticky scrollbar, keyboard focus, edge shadows).
 * `scrollAriaLabel` names that scroll region, e.g. "Systems".
 */
const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement> & {
    scrollAriaLabel?: string;
    /**
     * `compact`: tighter rows, header and cell padding for a dense reference
     * table (an error-code list, a result viewer) inside a card or panel.
     */
    density?: TableDensity;
    /**
     * `bare`: no {@link TableScroller} wrapper, for a table that sits inside a
     * container that already scrolls (a dialog body, a code-like viewer).
     */
    bare?: boolean;
  }
>(({ className, scrollAriaLabel, density = "default", bare = false, ...props }, ref) => {
  const table = (
    <table
      ref={ref}
      className={cn("w-full caption-bottom text-sm", className)}
      {...props}
    />
  );
  return (
    <TableDensityContext.Provider value={density}>
      {bare ? (
        table
      ) : (
        <TableScroller ariaLabel={scrollAriaLabel ?? props["aria-label"]}>{table}</TableScroller>
      )}
    </TableDensityContext.Provider>
  );
});
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead ref={ref} className={cn("bg-surface [&_tr]:border-b [&_tr]:border-border", className)} {...props} />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("bg-card [&_tr:last-child]:border-0", className)}
    {...props}
  />
));
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn(
      "border-t border-border bg-surface-inset font-medium [&>tr]:last:border-b-0",
      className
    )}
    {...props}
  />
));
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => {
  const compact = React.useContext(TableDensityContext) === "compact";
  return (
  <tr
    ref={ref}
    className={cn(
      compact ? "h-8" : "h-[var(--d-row)]",
      "border-b border-border transition-colors hover:bg-hover data-[state=selected]:bg-selection",
      focusRing,
      "focus-visible:ring-inset focus-visible:ring-offset-0",
      className
    )}
    {...props}
  />
  );
});
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => {
  const compact = React.useContext(TableDensityContext) === "compact";
  return (
  <th
    ref={ref}
    className={cn(
      compact ? "h-7 px-2" : "h-9 px-3",
      "text-left align-middle text-xs font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0 [&.numeric]:text-right",
      className
    )}
    {...props}
  />
  );
});
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => {
  const compact = React.useContext(TableDensityContext) === "compact";
  return (
  <td
    ref={ref}
    className={cn(
      compact ? "px-2 py-1" : "px-3 py-2",
      "align-middle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px] [&.numeric]:text-right",
      className
    )}
    {...props}
  />
  );
});
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn("mt-4 text-sm text-muted-foreground", className)}
    {...props}
  />
));
TableCaption.displayName = "TableCaption";

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
};
