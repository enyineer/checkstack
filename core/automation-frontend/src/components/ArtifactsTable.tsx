import React from "react";
import { Link } from "react-router";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  DateTimeText,
  IconButton,
  Panel,
  linkClass,
  NoValue,
} from "@checkstack/ui";
import type { ArtifactKeyDisplay, ArtifactRow } from "../pages/artifacts.logic";
import { ArtifactDataView } from "./ArtifactDataView";

const RelativeTime: React.FC<{ date: Date }> = ({ date }) => (
  <DateTimeText value={date} mode="relative" />
);

const KeyCell: React.FC<{ display: ArtifactKeyDisplay }> = ({ display }) => {
  if (display.kind === "link") {
    return (
      <Link to={display.href} className={linkClass}>
        {display.label}
      </Link>
    );
  }
  if (display.kind === "text") {
    return <span className="[overflow-wrap:anywhere] font-mono text-xs">{display.text}</span>;
  }
  return <NoValue />;
};

const StateCell: React.FC<{ row: ArtifactRow }> = ({ row }) => (
  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
    <StatusBadge status="neutral" size="sm" label={row.state === "open" ? "Open" : "Closed"} />
    {row.closedAt && (
      <span className="text-xs text-muted-foreground">
        <RelativeTime date={row.closedAt} />
      </span>
    )}
  </span>
);

const ExpandButton: React.FC<{
  row: ArtifactRow;
  expanded: boolean;
  onToggle: () => void;
  controls: string;
}> = ({ row, expanded, onToggle, controls }) => {
  const Icon = expanded ? ChevronDown : ChevronRight;
  return (
    <IconButton
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={controls}
      label={`${expanded ? "Hide" : "Show"} data of ${row.typeLabel}`}
      icon={<Icon aria-hidden="true" />}
    />
  );
};

/**
 * The Artifacts tab's list: status with closed time, type, key (a system key
 * links to the system), created time and the producing run. A row expands
 * to the artifact's data. A table from `sm` up, stacked cards below, so it
 * stays usable on a phone.
 */
export const ArtifactsTable: React.FC<{ rows: readonly ArtifactRow[] }> = ({
  rows,
}) => {
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const toggle = React.useCallback((id: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  return (
    <>
      <div className="hidden sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <span className="sr-only">Details</span>
              </TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Key</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const isExpanded = expanded.has(row.id);
              const detailId = `artifact-data-${row.id}`;
              return (
                <React.Fragment key={row.id}>
                  <TableRow className={cn(isExpanded && "border-b-0")}>
                    <TableCell className="w-10">
                      <ExpandButton
                        row={row}
                        expanded={isExpanded}
                        onToggle={() => toggle(row.id)}
                        controls={detailId}
                      />
                    </TableCell>
                    <TableCell>
                      <StateCell row={row} />
                    </TableCell>
                    <TableCell className="font-medium">{row.typeLabel}</TableCell>
                    <TableCell>
                      <KeyCell display={row.key} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <RelativeTime date={row.createdAt} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Link to={row.runHref} className={cn(linkClass, "text-xs")}>
                        Open run
                      </Link>
                    </TableCell>
                  </TableRow>
                  {isExpanded && (
                    <TableRow id={detailId}>
                      <TableCell colSpan={6}>
                        <ArtifactDataView data={row.data} schema={row.schema} />
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <ul className="flex flex-col gap-2 sm:hidden" aria-label="Artifacts">
        {rows.map((row) => {
          const isExpanded = expanded.has(row.id);
          const detailId = `artifact-data-mobile-${row.id}`;
          return (
            <Panel as="li" key={row.id}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium">{row.typeLabel}</p>
                  <p className="text-sm">
                    <KeyCell display={row.key} />
                  </p>
                </div>
                <ExpandButton
                  row={row}
                  expanded={isExpanded}
                  onToggle={() => toggle(row.id)}
                  controls={detailId}
                />
              </div>
              <div className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
                <StateCell row={row} />
                <span>
                  Created <RelativeTime date={row.createdAt} />
                </span>
                <Link to={row.runHref} className={linkClass}>
                  Open run
                </Link>
              </div>
              {isExpanded && (
                <div id={detailId} className="mt-3">
                  <ArtifactDataView data={row.data} schema={row.schema} />
                </div>
              )}
            </Panel>
          );
        })}
      </ul>
    </>
  );
};
