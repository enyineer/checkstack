import React, { useCallback, useState } from "react";
import { Link } from "react-router";
import { ChevronDown } from "lucide-react";
import type { TriageGroup } from "@checkstack/triage-common";
import {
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
} from "@checkstack/ui";
import { ageText, groupStateWord } from "../logic/group.logic";
import {
  isRowExpanded,
  issueChips,
  ownerCell,
} from "../logic/home-table.logic";
import { TriageGroupDetails } from "./TriageGroupDetails";

/** Shared props of the table and its phone layout. */
interface TriageTableProps {
  /** The rows to show (already filtered), worst first. */
  groups: readonly TriageGroup[];
  /** How many systems Home lists in total (drives "start expanded"). */
  groupCount: number;
  systemNames: ReadonlyMap<string, string>;
  grantedRules: readonly string[];
  now: Date;
}

/** One column of the table: header and width as data (see `tableMinWidth`). */
interface TriageColumn {
  id: "status" | "system" | "issues" | "since" | "owner" | "expand";
  /** Visible header; the expand column has only a screen-reader name. */
  header: string;
  srOnlyHeader?: boolean;
  /** CSS width; a column without one takes the spare width. */
  width?: string;
}

export const TRIAGE_TABLE_COLUMNS: readonly TriageColumn[] = [
  { id: "status", header: "Status", width: "8rem" },
  { id: "system", header: "System", width: "13rem" },
  { id: "issues", header: "Problems" },
  { id: "since", header: "Since", width: "5rem" },
  { id: "owner", header: "Owner", width: "11rem" },
  { id: "expand", header: "Details", srOnlyHeader: true, width: "3rem" },
];

/** Below this the table scrolls sideways instead of squeezing its columns. */
const MIN_WIDTH = tableMinWidth({
  columns: TRIAGE_TABLE_COLUMNS,
  fixedLayout: true,
  includeDesktopOnly: true,
});

const detailsId = (systemId: string) => `triage-row-details-${systemId}`;

/** True when a click landed on a control of its own (a link, a button). */
const isOwnControl = (event: React.MouseEvent): boolean =>
  event.target instanceof Element &&
  event.target.closest("a, button, [role='menuitem']") !== null;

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
  "inline-flex max-w-[14rem] items-center truncate rounded border border-border bg-surface-inset px-1.5 py-0.5 text-xs text-foreground";

const IssueChips: React.FC<{ group: TriageGroup }> = ({ group }) => {
  const { chips, moreCount, downstreamLabel } = issueChips({ group });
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

const OwnerCell: React.FC<{ group: TriageGroup }> = ({ group }) => {
  const { owner, acknowledged } = ownerCell({ group });
  if (!owner && !acknowledged) {
    return <span className="text-muted-foreground">-</span>;
  }
  return (
    <span className="flex min-w-0 flex-col">
      {owner && <span className="truncate">{owner}</span>}
      {acknowledged && (
        <span className="truncate text-xs text-muted-foreground">
          {acknowledged}
        </span>
      )}
    </span>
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

/** Expanded rows, keyed by system id: the user's toggles over the default rule. */
function useExpandedRows({ groupCount }: { groupCount: number }) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isExpanded = useCallback(
    (systemId: string) => isRowExpanded({ systemId, toggled, groupCount }),
    [toggled, groupCount],
  );
  const toggle = useCallback(
    (systemId: string) =>
      setToggled((previous) => ({
        ...previous,
        [systemId]: !isRowExpanded({ systemId, toggled: previous, groupCount }),
      })),
    [groupCount],
  );
  return { isExpanded, toggle };
}

/**
 * Home's "Needs attention" table: one row per system, worst first (Status,
 * System, Issues, Since, Owner). Clicking a row or its chevron expands it
 * INLINE into the system's details ({@link TriageGroupDetails}). With one or
 * two systems the rows start expanded. Below `md` the rows render as stacked
 * compact cards with the same expand behaviour.
 */
export const TriageTable: React.FC<TriageTableProps> = (props) => {
  const isMobile = useIsMobile();
  return isMobile ? <TriageCards {...props} /> : <TriageRowsTable {...props} />;
};

const TriageRowsTable: React.FC<TriageTableProps> = ({
  groups,
  groupCount,
  systemNames,
  grantedRules,
  now,
}) => {
  const { isExpanded, toggle } = useExpandedRows({ groupCount });
  const minWidthStyle: React.CSSProperties = MIN_WIDTH ? { minWidth: MIN_WIDTH } : {};
  return (
    <div className="overflow-clip rounded-lg border border-border bg-card">
      <Table className="table-fixed" style={minWidthStyle}>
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
            return (
              <React.Fragment key={group.systemId}>
                <TableRow
                  data-system-id={group.systemId}
                  className={cn("cursor-pointer", expanded && "border-b-0")}
                  onClick={(event) => {
                    if (!isOwnControl(event)) toggle(group.systemId);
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
                    <IssueChips group={group} />
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground numeric">
                    {ageText({ since: group.since, now })}
                  </TableCell>
                  <TableCell className="max-w-0">
                    <OwnerCell group={group} />
                  </TableCell>
                  <TableCell className="text-right">
                    <ExpandButton
                      group={group}
                      expanded={expanded}
                      onToggle={() => toggle(group.systemId)}
                    />
                  </TableCell>
                </TableRow>
                {expanded && (
                  <tr id={detailsId(group.systemId)} className="border-b border-border">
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

/** The phone layout: one compact opaque card per system, same expand rule. */
const TriageCards: React.FC<TriageTableProps> = ({
  groups,
  groupCount,
  systemNames,
  grantedRules,
  now,
}) => {
  const { isExpanded, toggle } = useExpandedRows({ groupCount });
  return (
    <ul className="flex flex-col gap-2" aria-label="Systems that need attention">
      {groups.map((group) => {
        const expanded = isExpanded(group.systemId);
        const { owner, acknowledged } = ownerCell({ group });
        const age = ageText({ since: group.since, now });
        return (
          <li
            key={group.systemId}
            data-system-id={group.systemId}
            className="overflow-hidden rounded-md border border-border bg-card"
          >
            <div
              className="flex cursor-pointer items-start gap-2 px-3 py-2.5"
              onClick={(event) => {
                if (!isOwnControl(event)) toggle(group.systemId);
              }}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex min-w-0 items-center gap-2">
                  {group.status && <StatusGlyph status={group.status} size={10} />}
                  <SystemName group={group} />
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {groupStateWord({ group })}
                    {age && ` · ${age}`}
                  </span>
                </div>
                <IssueChips group={group} />
                {(owner || acknowledged) && (
                  <p className="truncate text-xs text-muted-foreground">
                    {[owner, acknowledged].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              <ExpandButton
                group={group}
                expanded={expanded}
                onToggle={() => toggle(group.systemId)}
              />
            </div>
            {expanded && (
              <div id={detailsId(group.systemId)}>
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
