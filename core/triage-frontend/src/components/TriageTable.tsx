import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronDown } from "lucide-react";
import { ExtensionSlot } from "@checkstack/frontend-api";
import {
  TriageOwnerAssignSlot,
  type TriageGroup,
  type TriageOwnerAssignContext,
} from "@checkstack/triage-common";
import {
  Button,
  StatusGlyph,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  tableMinWidth,
  useIsMobile,
  usePerformance,
  isOwnControl,
} from "@checkstack/ui";
import { ageText, groupStateWord } from "../logic/group.logic";
import { primaryTarget } from "../logic/attention-rows.logic";
import {
  issueChips,
  ownerCell,
  ownerModel,
} from "../logic/home-table.logic";
import { rowTabIndex } from "../logic/keyboard.logic";
import { TriageGroupDetails } from "./TriageGroupDetails";

/** Shared props of the table and its phone layout. */
export interface TriageTableProps {
  /** The rows to show (already filtered and ordered). */
  groups: readonly TriageGroup[];
  /** How many systems Home lists in total (drives "start expanded"). */
  groupCount: number;
  systemNames: ReadonlyMap<string, string>;
  /** Environment id -> name, for the issue chips. */
  environmentNames: ReadonlyMap<string, string>;
  grantedRules: readonly string[];
  now: Date;
  /** Ids of every listed system (stable): lets the Assign filler resolve access once. */
  visibleSystemIds: readonly string[];
  /** The keyboard-active row (roving tabindex). */
  activeId: string | null;
  onActivate: (systemId: string) => void;
  isExpanded: (systemId: string) => boolean;
  onToggle: (systemId: string) => void;
}

/** One column of the table: header and width as data (see `tableMinWidth`). */
interface TriageColumn {
  id: "status" | "system" | "issues" | "since" | "owner" | "action" | "expand";
  /** Visible header; the expand column has only a screen-reader name. */
  header: string;
  srOnlyHeader?: boolean;
  /** CSS width; a column without one takes the spare width. */
  width?: string;
}

export const TRIAGE_TABLE_COLUMNS: readonly TriageColumn[] = [
  { id: "status", header: "State", width: "7rem" },
  { id: "system", header: "System", width: "12rem" },
  { id: "issues", header: "Problems" },
  { id: "since", header: "Since", width: "5rem" },
  { id: "owner", header: "Owner", width: "10rem" },
  { id: "action", header: "Open", width: "9rem", srOnlyHeader: true },
  { id: "expand", header: "Details", srOnlyHeader: true, width: "3rem" },
];

/** Below this the table scrolls sideways instead of squeezing its columns. */
const MIN_WIDTH = tableMinWidth({
  columns: TRIAGE_TABLE_COLUMNS,
  fixedLayout: true,
  includeDesktopOnly: true,
});

const detailsId = (systemId: string) => `triage-row-details-${systemId}`;

const StatusCell: React.FC<{ group: TriageGroup }> = ({ group }) => (
  <span className="inline-flex items-center gap-2">
    {group.status && <StatusGlyph status={group.status} size={10} />}
    <span className="font-medium">{groupStateWord({ group })}</span>
  </span>
);

const SystemName: React.FC<{ group: TriageGroup }> = ({ group }) =>
  group.systemHref ? (
    <Link
      to={group.systemHref}
      className="truncate rounded-sm font-semibold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {group.systemName}
    </Link>
  ) : (
    <span className="truncate font-semibold">{group.systemName}</span>
  );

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
        <span key={chip.id} className={CHIP_CLASSES} title={chip.label}>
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

/** "Since" is always shown: an unknown start reads "unknown", never blank. */
const SinceText: React.FC<{ group: TriageGroup; now: Date }> = ({ group, now }) => {
  const age = ageText({ since: group.since, now });
  return age === "" ? (
    <span className="text-muted-foreground">unknown</span>
  ) : (
    <>{age}</>
  );
};

/**
 * The owner of a row: the team, "Payments (editor)", or "No owner" with the
 * catalog's "Assign" link (only for callers who may manage the system).
 */
const OwnerCell: React.FC<{
  group: TriageGroup;
  visibleSystemIds: readonly string[];
}> = ({ group, visibleSystemIds }) => {
  const model = ownerModel({ group });
  const { owner, responder, acknowledged } = ownerCell({ group });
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
          <span>No owner</span>
          <ExtensionSlot slot={TriageOwnerAssignSlot} context={assignContext} />
        </span>
      ) : (
        <span className="truncate">{owner}</span>
      )}
      {responder && (
        <span className="truncate text-xs text-muted-foreground">{responder}</span>
      )}
      {acknowledged && (
        <span className="truncate text-xs text-muted-foreground">
          {acknowledged}
        </span>
      )}
    </span>
  );
};

/** The row's primary click target as a button; nothing when it leads nowhere. */
const PrimaryButton: React.FC<{
  group: TriageGroup;
  grantedRules: readonly string[];
  fullWidth?: boolean;
}> = ({ group, grantedRules, fullWidth }) => {
  const target = primaryTarget({ group, grantedRules });
  if (!target) return null;
  return (
    <Button
      asChild
      variant="secondary"
      size="sm"
      className={fullWidth ? "w-full" : undefined}
    >
      <Link
        to={target.href}
        aria-label={`${target.label}: ${group.systemName}`}
        data-primary-target={target.kind}
      >
        {target.label}
      </Link>
    </Button>
  );
};

/** The real expand control of a row (`aria-expanded` + `aria-controls`). */
const ExpandButton: React.FC<{
  group: TriageGroup;
  expanded: boolean;
  onToggle: () => void;
}> = ({ group, expanded, onToggle }) => {
  const { isLowPower } = usePerformance();
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={detailsId(group.systemId)}
      aria-label={`${expanded ? "Hide" : "Show"} details of ${group.systemName}`}
      onClick={onToggle}
      className="inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronDown
        aria-hidden
        className={cn(
          "size-4",
          !isLowPower && "transition-transform",
          expanded && "rotate-180",
        )}
      />
    </button>
  );
};

/**
 * Home's "Needs attention" table: one row per system (Down first, acknowledged
 * rows dimmed at the end), a chip per issue with its environment, how long,
 * who owns it and a primary button. Rows are a roving-tabindex list driven by
 * the keyboard shortcuts of `useHomeKeyboard`; clicking a row or its chevron
 * expands it INLINE into the system's details. Below `md` the rows render as
 * stacked cards with a full-width primary button.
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

const TriageRowsTable: React.FC<TriageTableProps> = ({
  groups,
  systemNames,
  environmentNames,
  grantedRules,
  now,
  visibleSystemIds,
  activeId,
  onActivate,
  isExpanded,
  onToggle,
}) => {
  const minWidthStyle: React.CSSProperties = MIN_WIDTH ? { minWidth: MIN_WIDTH } : {};
  const ids = groups.map((group) => group.systemId);
  return (
    <div className="overflow-clip">
      <Table
        className="table-fixed"
        style={minWidthStyle}
        aria-label="Systems that need attention"
      >
        <TableHeader>
          <TableRow>
            {TRIAGE_TABLE_COLUMNS.map((column) => (
              <TableHead
                key={column.id}
                style={column.width ? { width: column.width } : undefined}
              >
                {column.srOnlyHeader ? (
                  <span className="sr-only">{column.header}</span>
                ) : (
                  column.header
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((group) => {
            const expanded = isExpanded(group.systemId);
            const acknowledged = group.acknowledgement !== null;
            return (
              <React.Fragment key={group.systemId}>
                <TableRow
                  data-system-id={group.systemId}
                  data-acknowledged={acknowledged || undefined}
                  tabIndex={rowTabIndex({ id: group.systemId, ids, activeId })}
                  aria-label={`${group.systemName}: ${groupStateWord({ group })}`}
                  onFocus={(event) => {
                    // Only the row itself (not a link inside it) is the stop.
                    if (event.target === event.currentTarget) onActivate(group.systemId);
                  }}
                  className={cn(
                    "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    expanded && "border-b-0",
                    acknowledged && "opacity-70",
                  )}
                  onClick={(event) => {
                    onActivate(group.systemId);
                    if (!isOwnControl({ event })) onToggle(group.systemId);
                  }}
                >
                  <TableCell>
                    <StatusCell group={group} />
                  </TableCell>
                  <TableCell className="max-w-0">
                    <span className="flex min-w-0">
                      <SystemName group={group} />
                    </span>
                  </TableCell>
                  <TableCell>
                    <IssueChips group={group} environmentNames={environmentNames} />
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground numeric">
                    <SinceText group={group} now={now} />
                  </TableCell>
                  <TableCell className="max-w-0">
                    <OwnerCell group={group} visibleSystemIds={visibleSystemIds} />
                  </TableCell>
                  <TableCell>
                    <PrimaryButton group={group} grantedRules={grantedRules} fullWidth />
                  </TableCell>
                  <TableCell className="text-right">
                    <ExpandButton
                      group={group}
                      expanded={expanded}
                      onToggle={() => onToggle(group.systemId)}
                    />
                  </TableCell>
                </TableRow>
                {expanded && (
                  <tr
                    id={detailsId(group.systemId)}
                    data-details-for={group.systemId}
                    className="border-b border-border"
                  >
                    <td colSpan={TRIAGE_TABLE_COLUMNS.length} className="p-0">
                      <TriageGroupDetails
                        group={group}
                        systemNames={systemNames}
                        grantedRules={grantedRules}
                        now={now}
                        className="border-t border-inset"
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

/** The phone layout: one compact opaque card per system, a full-width primary button. */
const TriageCards: React.FC<TriageTableProps> = ({
  groups,
  systemNames,
  environmentNames,
  grantedRules,
  now,
  visibleSystemIds,
  activeId,
  onActivate,
  isExpanded,
  onToggle,
}) => {
  const ids = groups.map((group) => group.systemId);
  return (
    <ul className="divide-y divide-border" aria-label="Systems that need attention">
      {groups.map((group) => {
        const expanded = isExpanded(group.systemId);
        const acknowledged = group.acknowledgement !== null;
        return (
          <li
            key={group.systemId}
            data-system-id={group.systemId}
            data-acknowledged={acknowledged || undefined}
            tabIndex={rowTabIndex({ id: group.systemId, ids, activeId })}
            aria-label={`${group.systemName}: ${groupStateWord({ group })}`}
            onFocus={(event) => {
              if (event.target === event.currentTarget) onActivate(group.systemId);
            }}
            className={cn(
              "overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              acknowledged && "opacity-70",
            )}
          >
            {/* clickable-ok: pointer shortcut; the focusable <li> above is the keyboard stop (roving tabindex, Enter toggles through the page's keyboard handler) */}
            <div
              className="cursor-pointer space-y-1.5 px-4 py-2.5"
              onClick={(event) => {
                onActivate(group.systemId);
                if (!isOwnControl({ event })) onToggle(group.systemId);
              }}
            >
              {/* The chevron sits on the title line so the primary button
                  below spans the card's full width. */}
              <div className="flex min-w-0 items-center gap-2">
                {group.status && <StatusGlyph status={group.status} size={10} />}
                <SystemName group={group} />
                <span className="shrink-0 text-xs text-muted-foreground">
                  {groupStateWord({ group })} · <SinceText group={group} now={now} />
                </span>
                <span className="ml-auto">
                  <ExpandButton
                    group={group}
                    expanded={expanded}
                    onToggle={() => onToggle(group.systemId)}
                  />
                </span>
              </div>
              <IssueChips group={group} environmentNames={environmentNames} />
              <p className="text-xs">
                <OwnerCell group={group} visibleSystemIds={visibleSystemIds} />
              </p>
              <PrimaryButton group={group} grantedRules={grantedRules} fullWidth />
            </div>
            {expanded && (
              <div id={detailsId(group.systemId)} data-details-for={group.systemId}>
                <TriageGroupDetails
                  group={group}
                  systemNames={systemNames}
                  grantedRules={grantedRules}
                  now={now}
                  className="border-t border-inset"
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};
