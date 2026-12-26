import React from "react";
import {
  DataTable,
  EmptyHint,
  Toggle,
  type ListColumns,
} from "@checkstack/ui";
import { Lock, Settings } from "lucide-react";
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
  const columns: ListColumns<SystemRowView> = {
    name: {
      text: ({ row }) => row.systemName,
      badge: ({ row, unsaved }) => {
        const reason = readOnlyReason(row.systemId);
        if (reason === undefined && !unsaved) return null;
        return (
          <span className="flex items-center gap-2">
            {reason !== undefined && (
              <span title={reason}>
                <Lock className="h-3.5 w-3.5 text-muted-foreground" role="img" aria-label={reason} />
              </span>
            )}
            {unsaved && (
              <span className="h-2 w-2 rounded-sm bg-foreground" role="img" aria-label="Unsaved" title="Unsaved" />
            )}
          </span>
        );
      },
    },
    facts: [
      {
        id: "runs",
        header: "Runs",
        priority: "high",
        card: true,
        width: "4rem",
        cell: ({ row, raw }) => (
          <Toggle
            checked={row.enabled}
            disabled={readOnlyReason(row.systemId) !== undefined}
            ariaLabel={`Run on ${row.systemName}`}
            onCheckedChange={(enabled) => onChange({ ...raw, enabled })}
          />
        ),
      },
      {
        id: "environments",
        header: "Environments",
        priority: "medium",
        card: true,
        width: "10rem",
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {describeEnvironments({
              row,
              systemEnvironmentIds: systemEnvironmentIds(row.systemId),
              environmentName,
            })}
          </span>
        ),
      },
      {
        id: "locations",
        header: "Locations",
        priority: "medium",
        card: true,
        width: "10rem",
        cell: ({ row }) => (
          <span className="text-muted-foreground">{describeLocations({ row, satelliteName })}</span>
        ),
      },
      {
        id: "settings",
        header: "Settings",
        priority: "low",
        card: false,
        width: "10rem",
        cell: ({ overrides }) => (
          <span className={overrides.length > 0 ? "text-foreground" : "text-muted-foreground"}>
            {overrideLabel(overrides)}
          </span>
        ),
      },
    ],
    actions: ({ row }) => ({
      primary: { label: "Settings", icon: Settings, onClick: () => onOpen(row.systemId) },
      more:
        readOnlyReason(row.systemId) === undefined
          ? [{ kind: "remove", onClick: () => onRemove(row.systemId) }]
          : [],
    }),
  };
  return (
    <DataTable
      data={[...rows]}
      columns={columns}
      noun={{ singular: "system", plural: "systems" }}
      getRowId={({ row }) => row.systemId}
      searchable={false}
      sortable={false}
      onRowClick={({ row }) => onOpen(row.systemId)}
      emptyState={
        <EmptyHint>No systems yet. A check runs only on the systems you add here.</EmptyHint>
      }
    />
  );
}
