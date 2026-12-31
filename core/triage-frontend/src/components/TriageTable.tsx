import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronDown } from "lucide-react";
import { ExtensionSlot } from "@checkstack/frontend-api";
import {
  TriageOwnerAssignSlot,
  type TriageGroup,
  type TriageOwnerAssignContext,
  type TriageSpanningIssue,
} from "@checkstack/triage-common";
import {
  Button,
  IconButton,
  StatusGlyph,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  focusRing,
  standaloneLinkClass,
  tableMinWidth,
  useIsMobile,
  usePerformance,
  isOwnControl,
} from "@checkstack/ui";
import { ageText, groupStateWord } from "../logic/group.logic";
import {
  affectedText,
  rowName,
  rowTarget,
  staleUpdateText,
  type AttentionRow,
} from "../logic/attention-rows.logic";
import {
  handlingText,
  issueChips,
  ownerModel,
  ownerText,
} from "../logic/home-table.logic";
import { rowTabIndex } from "../logic/keyboard.logic";
import { IncidentRowDetails } from "./IncidentRowDetails";
import { TriageGroupDetails } from "./TriageGroupDetails";

/** Shared props of the table and its phone layout. */
export interface TriageTableProps {
  /** The rows to show (already filtered and ordered). */
  rows: readonly AttentionRow[];
  /** Name of the list for assistive technology. */
  ariaLabel: string;
  systemNames: ReadonlyMap<string, string>;
  /** Environment id -> name, for the issue chips. */
  environmentNames: ReadonlyMap<string, string>;
  grantedRules: readonly string[];
  now: Date;
  /** Label of the scope Home shows, for an incident outside it. */
  scopeLabel: string;
  /** Ids of every listed system (stable): lets the Assign filler resolve access once. */
  visibleSystemIds: readonly string[];
  /** The keyboard-active row (roving tabindex). */
  activeId: string | null;
  onActivate: (rowId: string) => void;
  isExpanded: (rowId: string) => boolean;
  onToggle: (rowId: string) => void;
}

/** One column of the table: header and width as data (see `tableMinWidth`). */
interface TriageColumn {
  id: "status" | "system" | "issues" | "since" | "owner" | "action" | "expand";
  /** Visible header. */
  header?: string;
  /** Screen-reader-only name of a column with no visible header. */
  srOnlyHeader?: string;
  /** CSS width; a column without one takes the spare width. */
  width?: string;
}

export const TRIAGE_TABLE_COLUMNS: readonly TriageColumn[] = [
  { id: "status", header: "Status", width: "7rem" },
  { id: "system", header: "Name", width: "12rem" },
  { id: "issues", header: "Problems" },
  { id: "owner", header: "Owning team", width: "10rem" },
  { id: "since", header: "Since", width: "5rem" },
  { id: "action", srOnlyHeader: "Actions", width: "9rem" },
  { id: "expand", srOnlyHeader: "Details", width: "3rem" },
];

/** Below this the table scrolls sideways instead of squeezing its columns. */
const MIN_WIDTH = tableMinWidth({
  columns: TRIAGE_TABLE_COLUMNS,
  fixedLayout: true,
});

const detailsId = (rowId: string) => `triage-row-details-${rowId.replaceAll(/[^\w-]/g, "-")}`;

/** "Down" for a system, "Critical" for an incident: the word next to the glyph. */
const rowStateWord = ({ row }: { row: AttentionRow }): string =>
  row.kind === "issue"
    ? (row.issue.severityLabel ?? groupStateWord({ group: row.issue }))
    : groupStateWord({ group: row.group });

const rowStatus = ({ row }: { row: AttentionRow }) =>
  row.kind === "issue" ? row.issue.status : row.group.status;

/** What a row is called for assistive technology: "INC-2 Payments down: Critical". */
const rowLabel = ({ row }: { row: AttentionRow }): string =>
  `${row.kind === "issue" && row.issue.reference ? `${row.issue.reference} ` : ""}${rowName({ row })}: ${rowStateWord({ row })}`;

const StatusCell: React.FC<{ row: AttentionRow }> = ({ row }) => {
  const status = rowStatus({ row });
  return (
    <span className="inline-flex items-center gap-2">
      {status && <StatusGlyph status={status} size={10} />}
      <span className="font-medium">{rowStateWord({ row })}</span>
    </span>
  );
};

/** The row's name as a link when it leads somewhere the caller may open. */
const RowName: React.FC<{
  row: AttentionRow;
  grantedRules: readonly string[];
}> = ({ row, grantedRules }) => {
  const href =
    row.kind === "issue" ? rowTarget({ row, grantedRules })?.href : row.group.systemHref;
  // An incident's title is a sentence: it may take two lines, never one cut short.
  const shape =
    row.kind === "issue"
      ? "line-clamp-2 [overflow-wrap:anywhere] whitespace-normal"
      : "truncate";
  return href ? (
    <Link
      to={href}
      className={cn("max-w-full rounded-sm font-semibold", standaloneLinkClass, focusRing)}
    >
      <span className={cn("block", shape)}>{rowName({ row })}</span>
    </Link>
  ) : (
    <span className={cn("font-semibold", shape)}>{rowName({ row })}</span>
  );
};

const CHIP_CLASSES =
  "inline-flex max-w-[16rem] items-center truncate rounded border border-border bg-surface-inset px-1.5 py-0.5 text-xs text-foreground";

const IssueChips: React.FC<{
  group: TriageGroup;
  environmentNames: ReadonlyMap<string, string>;
}> = ({ group, environmentNames }) => {
  const { chips, moreCount, downstreamLabel } = issueChips({
    group,
    environmentNames,
  });
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {chips.map((chip) => (
        <span key={chip.id} data-issue-chip="" className={CHIP_CLASSES} title={chip.label}>
          <span className="truncate">{chip.label}</span>
        </span>
      ))}
      {moreCount > 0 && (
        <span className="text-xs text-muted-foreground">+{moreCount}</span>
      )}
      {downstreamLabel && (
        <span className={cn(CHIP_CLASSES, "text-muted-foreground")}>
          {downstreamLabel}
        </span>
      )}
    </span>
  );
};

/** What an incident row says about itself: its number, whom it affects, whether it went quiet. */
const IncidentFacts: React.FC<{
  issue: TriageSpanningIssue;
  scopeLabel: string;
  now: Date;
}> = ({ issue, scopeLabel, now }) => {
  const stale = staleUpdateText({ updatedAt: issue.updatedAt, now });
  return (
    <span className="flex min-w-0 flex-col gap-0.5 text-sm">
      <span className="[overflow-wrap:anywhere]">
        <span className="text-muted-foreground">
          {issue.reference ?? issue.kindLabel} affects{" "}
        </span>
        {affectedText({
          names: issue.systems.map((system) => system.name),
          total: issue.systemCount,
        })}
      </span>
      {(!issue.inScope || stale) && (
        <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {!issue.inScope && <span>Outside {scopeLabel}</span>}
          {stale && <span className="text-status-degraded-text">{stale}</span>}
        </span>
      )}
    </span>
  );
};

const RowProblems: React.FC<{
  row: AttentionRow;
  environmentNames: ReadonlyMap<string, string>;
  scopeLabel: string;
  now: Date;
}> = ({ row, environmentNames, scopeLabel, now }) =>
  row.kind === "issue" ? (
    <IncidentFacts issue={row.issue} scopeLabel={scopeLabel} now={now} />
  ) : (
    <IssueChips group={row.group} environmentNames={environmentNames} />
  );

const rowAge = ({ row, now }: { row: AttentionRow; now: Date }): string =>
  ageText({ since: row.kind === "issue" ? row.issue.since : row.group.since, now });

/** One line about who has it, in full words that never truncate. */
const HandlingLine: React.FC<{ text: string | null }> = ({ text }) =>
  text === null ? null : (
    <span className="text-xs text-foreground [overflow-wrap:anywhere]">{text}</span>
  );

/**
 * The owner of a system: the team, "Payments (editor)", or "No owning team"
 * with the catalog's "Assign" link (only for callers who may manage the
 * system), then who is handling it.
 */
const OwnerCell: React.FC<{
  group: TriageGroup;
  visibleSystemIds: readonly string[];
  now: Date;
}> = ({ group, visibleSystemIds, now }) => {
  const model = ownerModel({ group });
  // One context object per row and list: the slot's memo bail-out keeps the
  // fillers from re-rendering while the row is unchanged.
  const assignContext = useMemo<TriageOwnerAssignContext>(
    () => ({
      systemId: group.systemId,
      systemName: group.systemName,
      visibleSystemIds,
    }),
    [group.systemId, group.systemName, visibleSystemIds],
  );
  return (
    <span className="flex min-w-0 flex-col">
      {model.kind === "none" ? (
        <span className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
          <span>{ownerText({ model })}</span>
          <ExtensionSlot slot={TriageOwnerAssignSlot} context={assignContext} />
        </span>
      ) : (
        <span className="truncate">{ownerText({ model })}</span>
      )}
      <HandlingLine
        text={handlingText({
          acknowledgement: group.acknowledgement,
          responder: group.responder,
          now,
        })}
      />
    </span>
  );
};

const RowOwner: React.FC<{
  row: AttentionRow;
  visibleSystemIds: readonly string[];
  now: Date;
}> = ({ row, visibleSystemIds, now }) =>
  row.kind === "issue" ? (
    <HandlingLine
      text={handlingText({ acknowledgement: row.issue.acknowledgement, now })}
    />
  ) : (
    <OwnerCell group={row.group} visibleSystemIds={visibleSystemIds} now={now} />
  );

/** The row's primary click target as a button; nothing when it leads nowhere. */
const PrimaryButton: React.FC<{
  row: AttentionRow;
  grantedRules: readonly string[];
}> = ({ row, grantedRules }) => {
  const target = rowTarget({ row, grantedRules });
  if (!target) return null;
  return (
    <Button asChild variant="secondary" size="sm" className="w-full">
      <Link
        to={target.href}
        aria-label={`${target.label}: ${rowName({ row })}`}
        data-primary-target={target.kind}
      >
        {target.label}
      </Link>
    </Button>
  );
};

/** The real expand control of a row (`aria-expanded` + `aria-controls`). */
const ExpandButton: React.FC<{
  row: AttentionRow;
  expanded: boolean;
  onToggle: () => void;
}> = ({ row, expanded, onToggle }) => {
  const { isLowPower } = usePerformance();
  return (
    <IconButton
      aria-expanded={expanded}
      aria-controls={detailsId(row.id)}
      label={`${expanded ? "Hide" : "Show"} details of ${rowName({ row })}`}
      onClick={onToggle}
      icon={
        <ChevronDown
          aria-hidden
          className={cn(!isLowPower && "transition-transform", expanded && "rotate-180")}
        />
      }
    />
  );
};

/** A row's expanded part: the incident's systems, or the system's problems. */
const RowDetails: React.FC<
  Pick<TriageTableProps, "systemNames" | "grantedRules" | "now"> & { row: AttentionRow }
> = ({ row, systemNames, grantedRules, now }) =>
  row.kind === "issue" ? (
    <IncidentRowDetails
      issue={row.issue}
      systems={row.systems}
      systemNames={systemNames}
      now={now}
      className="border-t border-inset"
    />
  ) : (
    <TriageGroupDetails
      group={row.group}
      systemNames={systemNames}
      grantedRules={grantedRules}
      now={now}
      className="border-t border-inset"
    />
  );

/** What identifies a row in the page: tests, the keyboard and the tour read it. */
const rowAttributes = ({ row }: { row: AttentionRow }) => ({
  "data-row-id": row.id,
  "data-system-id": row.kind === "system" ? row.id : undefined,
});

/**
 * Home's "Needs attention" rows: an incident or a system each, worst first,
 * with what is wrong, how long, who owns it and a primary button. Rows are a
 * roving-tabindex list driven by the keyboard shortcuts of `useHomeKeyboard`;
 * clicking a row or its chevron expands it INLINE into its details. Where the
 * table does not fit, the rows render as stacked cards with a full-width
 * primary button. Every row has full contrast, also one somebody is handling.
 */
export const TriageTable: React.FC<TriageTableProps> = (props) => {
  const isMobile = useIsMobile();
  // The layout follows the width of the CARD, not the viewport: an open side
  // panel (Assistant, Tour) narrows the content column on a wide screen, and
  // a table that no longer fits would otherwise clip its action column.
  const { ref, fits } = useTableFits();
  return (
    <div ref={ref}>
      {isMobile || !fits ? (
        <TriageCards {...props} />
      ) : (
        <TriageRowsTable {...props} />
      )}
    </div>
  );
};

/** Rem of the table's minimum width (the sum of its declared columns). */
const MIN_TABLE_REM = TRIAGE_TABLE_COLUMNS.reduce(
  (sum, column) => sum + (column.width ? Number.parseFloat(column.width) : 12),
  0,
);

/**
 * Whether the container is wide enough for the table (true until measured, so
 * the first paint on a desktop is the table).
 */
function useTableFits(): { ref: React.RefObject<HTMLDivElement | null>; fits: boolean } {
  const ref = useRef<HTMLDivElement | null>(null);
  const [fits, setFits] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const rootPx =
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      if (width > 0) setFits(width >= MIN_TABLE_REM * rootPx);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, fits };
}

const ROW_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

const TriageRowsTable: React.FC<TriageTableProps> = ({
  rows,
  ariaLabel,
  systemNames,
  environmentNames,
  grantedRules,
  now,
  scopeLabel,
  visibleSystemIds,
  activeId,
  onActivate,
  isExpanded,
  onToggle,
}) => {
  const minWidthStyle: React.CSSProperties = MIN_WIDTH ? { minWidth: MIN_WIDTH } : {};
  const ids = rows.map((row) => row.id);
  return (
    <div className="overflow-clip">
      <Table className="table-fixed" style={minWidthStyle} aria-label={ariaLabel}>
        <TableHeader>
          <TableRow>
            {TRIAGE_TABLE_COLUMNS.map((column) => (
              <TableHead
                key={column.id}
                style={column.width ? { width: column.width } : undefined}
              >
                {column.srOnlyHeader ? (
                  <span className="sr-only">{column.srOnlyHeader}</span>
                ) : (
                  column.header
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const expanded = isExpanded(row.id);
            return (
              <React.Fragment key={row.id}>
                <TableRow
                  {...rowAttributes({ row })}
                  tabIndex={rowTabIndex({ id: row.id, ids, activeId })}
                  aria-label={rowLabel({ row })}
                  onFocus={(event) => {
                    // Only the row itself (not a link inside it) is the stop.
                    if (event.target === event.currentTarget) onActivate(row.id);
                  }}
                  className={cn("cursor-pointer", ROW_FOCUS, expanded && "border-b-0")}
                  onClick={(event) => {
                    onActivate(row.id);
                    if (!isOwnControl({ event })) onToggle(row.id);
                  }}
                >
                  <TableCell>
                    <StatusCell row={row} />
                  </TableCell>
                  <TableCell className="max-w-0">
                    <span className="flex min-w-0">
                      <RowName row={row} grantedRules={grantedRules} />
                    </span>
                  </TableCell>
                  <TableCell>
                    <RowProblems
                      row={row}
                      environmentNames={environmentNames}
                      scopeLabel={scopeLabel}
                      now={now}
                    />
                  </TableCell>
                  <TableCell className="max-w-0">
                    <RowOwner row={row} visibleSystemIds={visibleSystemIds} now={now} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
                    {rowAge({ row, now })}
                  </TableCell>
                  <TableCell>
                    <PrimaryButton row={row} grantedRules={grantedRules} />
                  </TableCell>
                  <TableCell className="text-right">
                    <ExpandButton
                      row={row}
                      expanded={expanded}
                      onToggle={() => onToggle(row.id)}
                    />
                  </TableCell>
                </TableRow>
                {expanded && (
                  <tr
                    id={detailsId(row.id)}
                    data-details-for={row.id}
                    className="border-b border-border"
                  >
                    <td colSpan={TRIAGE_TABLE_COLUMNS.length} className="p-0">
                      <RowDetails
                        row={row}
                        systemNames={systemNames}
                        grantedRules={grantedRules}
                        now={now}
                      />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
};

/** The phone layout: one compact opaque card per row, a full-width primary button. */
const TriageCards: React.FC<TriageTableProps> = ({
  rows,
  ariaLabel,
  systemNames,
  environmentNames,
  grantedRules,
  now,
  scopeLabel,
  visibleSystemIds,
  activeId,
  onActivate,
  isExpanded,
  onToggle,
}) => {
  const ids = rows.map((row) => row.id);
  return (
    <ul className="divide-y divide-border" aria-label={ariaLabel}>
      {rows.map((row) => {
        const expanded = isExpanded(row.id);
        const status = rowStatus({ row });
        const age = rowAge({ row, now });
        return (
          <li
            key={row.id}
            {...rowAttributes({ row })}
            tabIndex={rowTabIndex({ id: row.id, ids, activeId })}
            aria-label={rowLabel({ row })}
            onFocus={(event) => {
              if (event.target === event.currentTarget) onActivate(row.id);
            }}
            className={cn("overflow-hidden", ROW_FOCUS)}
          >
            {/* clickable-ok: pointer shortcut; the focusable <li> above is the keyboard stop (roving tabindex, Enter toggles through the page's keyboard handler) */}
            <div
              className="cursor-pointer space-y-1.5 px-4 py-2.5"
              onClick={(event) => {
                onActivate(row.id);
                if (!isOwnControl({ event })) onToggle(row.id);
              }}
            >
              {/* The chevron sits on the title line so the primary button
                  below spans the card's full width. */}
              <div className="flex min-w-0 items-center gap-2">
                {status && <StatusGlyph status={status} size={10} />}
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <RowName row={row} grantedRules={grantedRules} />
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {[rowStateWord({ row }), age].filter((part) => part !== "").join(" · ")}
                  </span>
                </span>
                <span className="ml-auto">
                  <ExpandButton
                    row={row}
                    expanded={expanded}
                    onToggle={() => onToggle(row.id)}
                  />
                </span>
              </div>
              <RowProblems
                row={row}
                environmentNames={environmentNames}
                scopeLabel={scopeLabel}
                now={now}
              />
              <div className="text-xs empty:hidden">
                <RowOwner row={row} visibleSystemIds={visibleSystemIds} now={now} />
              </div>
              <PrimaryButton row={row} grantedRules={grantedRules} />
            </div>
            {expanded && (
              <div id={detailsId(row.id)} data-details-for={row.id}>
                <RowDetails
                  row={row}
                  systemNames={systemNames}
                  grantedRules={grantedRules}
                  now={now}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};
