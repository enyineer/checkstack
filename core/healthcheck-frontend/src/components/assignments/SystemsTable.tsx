import React from "react";
import {
  Button,
  EmptyHint,
  FactList,
  Panel,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Toggle,
  cn,
  touchTargetHeight,
  useIsMobile,
} from "@checkstack/ui";
import { Lock, Trash } from "lucide-react";
import { overrideLabel, type AssignmentRow, type SystemRowView } from "./staged-systems.logic";

export interface SystemsTableProps {
  rows: ReadonlyArray<SystemRowView>;
  /** Environment names by id (for the environments column). */
  environmentName: (id: string) => string;
  /** Environments a system belongs to, by system id. */
  systemEnvironmentIds: (systemId: string) => ReadonlyArray<string>;
  satelliteName: (id: string) => string;
  /** Why the caller cannot change a system (no manage access, GitOps), or undefined. */
  readOnlyReason: (systemId: string) => string | undefined;
  onOpen: (systemId: string) => void;
  onChange: (row: AssignmentRow) => void;
  onRemove: (systemId: string) => void;
}

function describeEnvironments({
  row,
  systemEnvironmentIds,
  environmentName,
}: {
  row: AssignmentRow;
  systemEnvironmentIds: ReadonlyArray<string>;
  environmentName: (id: string) => string;
}): string {
  if (row.environmentIds === null) {
    return systemEnvironmentIds.length === 0
      ? "No environments"
      : `All (${systemEnvironmentIds.length})`;
  }
  if (row.environmentIds.length === 0) return "None";
  return row.environmentIds.map((id) => environmentName(id)).join(", ");
}

function describeLocations({
  row,
  satelliteName,
}: {
  row: AssignmentRow;
  satelliteName: (id: string) => string;
}): string {
  const names = [...(row.includeLocal ? ["Local"] : []), ...row.satelliteIds.map((id) => satelliteName(id))];
  return names.length === 0 ? "No location" : names.join(", ");
}

/**
 * The systems a check runs on. One row per system with what it runs as;
 * a row opens the system's settings sheet. Every value comes from props:
 * no per-row hooks (access verdicts and locks are batched by the page).
 */
export function SystemsTable({
  rows,
  environmentName,
  systemEnvironmentIds,
  satelliteName,
  readOnlyReason,
  onOpen,
  onChange,
  onRemove,
}: SystemsTableProps): React.ReactElement {
  const isMobile = useIsMobile();
  if (rows.length === 0) {
    return (
      <EmptyHint>No systems yet. A check runs only on the systems you add here.</EmptyHint>
    );
  }
  if (isMobile) {
    // One card per system: the five table columns do not fit a phone.
    return (
      <ul className="space-y-2" aria-label="Systems this check runs on">
        {rows.map(({ row, raw, unsaved, overrides }) => {
          const reason = readOnlyReason(row.systemId);
          return (
            <Panel as="li" key={row.systemId}>
              <div className="flex items-center gap-3">
                <Toggle
                  checked={row.enabled}
                  disabled={reason !== undefined}
                  ariaLabel={`Run on ${row.systemName}`}
                  onCheckedChange={(enabled) => onChange({ ...raw, enabled })}
                />
                <Button
                  variant="ghost"
                  size="inline"
                  className={cn("flex min-w-0 flex-1 items-center justify-start gap-2 text-left font-medium hover:bg-transparent hover:underline", touchTargetHeight)}
                  onClick={() => onOpen(row.systemId)}
                >
                  {reason !== undefined && <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={reason} />}
                  <span className="min-w-0 break-words">{row.systemName}</span>
                  {unsaved && (
                    <span className="h-2 w-2 shrink-0 rounded-sm bg-foreground" role="img" aria-label="Unsaved" title="Unsaved" />
                  )}
                </Button>
                {reason === undefined && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 text-destructive hover:text-destructive"
                    aria-label={`Remove ${row.systemName}`}
                    onClick={() => onRemove(row.systemId)}
                  >
                    <Trash className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <FactList
                className="mt-2"
                facts={[
                  {
                    label: "Environments",
                    value: describeEnvironments({
                      row,
                      systemEnvironmentIds: systemEnvironmentIds(row.systemId),
                      environmentName,
                    }),
                  },
                  { label: "Locations", value: describeLocations({ row, satelliteName }) },
                  {
                    label: "Settings",
                    value: (
                      <span className={overrides.length > 0 ? "text-foreground" : "text-muted-foreground"}>
                        {overrideLabel(overrides)}
                      </span>
                    ),
                  },
                ]}
              />
            </Panel>
          );
        })}
      </ul>
    );
  }
  return (
    <Panel padding="none" className="overflow-hidden">
      <Table scrollAriaLabel="Systems this check runs on">
        <TableHeader className="bg-surface-inset">
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className="w-16 font-medium">
              Runs
            </TableHead>
            <TableHead scope="col" className="font-medium">
              System
            </TableHead>
            <TableHead scope="col" className="font-medium">
              Environments
            </TableHead>
            <TableHead scope="col" className="font-medium">
              Locations
            </TableHead>
            <TableHead scope="col" className="font-medium">
              Settings
            </TableHead>
            <TableHead scope="col" className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ row, raw, unsaved, overrides }) => {
            const reason = readOnlyReason(row.systemId);
            return (
              // clickable-ok: pointer shortcut for the row; the keyboard path is the system-name button in the second cell
              <TableRow
                key={row.systemId}
                className="cursor-pointer"
                onClick={() => onOpen(row.systemId)}
              >
                {/* clickable-ok: stop-propagation wrapper so the toggle does not open the row; it adds no action */}
                <TableCell onClick={(event) => event.stopPropagation()}>
                  <Toggle
                    checked={row.enabled}
                    disabled={reason !== undefined}
                    ariaLabel={`Run on ${row.systemName}`}
                    onCheckedChange={(enabled) => onChange({ ...raw, enabled })}
                  />
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="inline"
                    className={cn(
                      "flex items-center justify-start gap-2 text-left font-medium hover:bg-transparent hover:underline",
                      touchTargetHeight,
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(row.systemId);
                    }}
                  >
                    {reason !== undefined && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label={reason} />}
                    {row.systemName}
                    {unsaved && (
                      <span
                        className="h-2 w-2 rounded-sm bg-foreground"
                        role="img"
                        aria-label="Unsaved"
                        title="Unsaved"
                      />
                    )}
                  </Button>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {describeEnvironments({
                    row,
                    systemEnvironmentIds: systemEnvironmentIds(row.systemId),
                    environmentName,
                  })}
                </TableCell>
                <TableCell className="text-muted-foreground">{describeLocations({ row, satelliteName })}</TableCell>
                <TableCell className={cn(overrides.length > 0 ? "text-foreground" : "text-muted-foreground")}>
                  {overrideLabel(overrides)}
                </TableCell>
                {/* clickable-ok: stop-propagation wrapper so Remove does not open the row; it adds no action */}
                <TableCell className="text-right" onClick={(event) => event.stopPropagation()}>
                  {reason === undefined && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive hover:text-destructive"
                      aria-label={`Remove ${row.systemName}`}
                      onClick={() => onRemove(row.systemId)}
                    >
                      <Trash className="h-4 w-4" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Panel>
  );
}
