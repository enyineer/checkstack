import React from "react";
import { Button, TableScroller, Toggle, cn, useIsMobile } from "@checkstack/ui";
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
      <p className="rounded-md border border-dashed border-border bg-card p-4 text-sm text-muted-foreground">
        No systems yet. A check runs only on the systems you add here.
      </p>
    );
  }
  if (isMobile) {
    // One card per system: the five table columns do not fit a phone.
    return (
      <ul className="space-y-2" aria-label="Systems this check runs on">
        {rows.map(({ row, raw, unsaved, overrides }) => {
          const reason = readOnlyReason(row.systemId);
          return (
            <li key={row.systemId} className="rounded-md border border-border bg-card p-3">
              <div className="flex items-center gap-3">
                <Toggle
                  checked={row.enabled}
                  disabled={reason !== undefined}
                  aria-label={`Run on ${row.systemName}`}
                  onCheckedChange={(enabled) => onChange({ ...raw, enabled })}
                />
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left font-medium hover:underline"
                  onClick={() => onOpen(row.systemId)}
                >
                  {reason !== undefined && <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={reason} />}
                  <span className="min-w-0 break-words">{row.systemName}</span>
                  {unsaved && (
                    <span className="h-2 w-2 shrink-0 rounded-sm bg-foreground" role="img" aria-label="Unsaved" title="Unsaved" />
                  )}
                </button>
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
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Environments</dt>
                <dd>
                  {describeEnvironments({
                    row,
                    systemEnvironmentIds: systemEnvironmentIds(row.systemId),
                    environmentName,
                  })}
                </dd>
                <dt className="text-muted-foreground">Locations</dt>
                <dd>{describeLocations({ row, satelliteName })}</dd>
                <dt className="text-muted-foreground">Settings</dt>
                <dd className={overrides.length > 0 ? "text-foreground" : "text-muted-foreground"}>
                  {overrideLabel(overrides)}
                </dd>
              </dl>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <TableScroller label="Systems this check runs on" className="rounded-md border border-border bg-card">
      <table className="w-full text-sm">
        <thead className="border-b border-border bg-surface-inset text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="w-16 px-3 py-2 font-medium">
              Runs
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              System
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Environments
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Locations
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Settings
            </th>
            <th scope="col" className="w-12 px-3 py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, raw, unsaved, overrides }) => {
            const reason = readOnlyReason(row.systemId);
            return (
              // clickable-ok: pointer shortcut for the row; the keyboard path is the system-name button in the second cell
              <tr
                key={row.systemId}
                className="cursor-pointer border-b border-border last:border-b-0 hover:bg-hover"
                onClick={() => onOpen(row.systemId)}
              >
                {/* clickable-ok: stop-propagation wrapper so the toggle does not open the row; it adds no action */}
                <td className="px-3 py-2" onClick={(event) => event.stopPropagation()}>
                  <Toggle
                    checked={row.enabled}
                    disabled={reason !== undefined}
                    aria-label={`Run on ${row.systemName}`}
                    onCheckedChange={(enabled) => onChange({ ...raw, enabled })}
                  />
                </td>
                <td className="px-3 py-2">
                  <button
                    type="button"
                    className="flex items-center gap-2 text-left font-medium hover:underline"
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
                  </button>
                </td>
                <td className="px-3 py-2 text-muted-foreground">
                  {describeEnvironments({
                    row,
                    systemEnvironmentIds: systemEnvironmentIds(row.systemId),
                    environmentName,
                  })}
                </td>
                <td className="px-3 py-2 text-muted-foreground">{describeLocations({ row, satelliteName })}</td>
                <td className={cn("px-3 py-2", overrides.length > 0 ? "text-foreground" : "text-muted-foreground")}>
                  {overrideLabel(overrides)}
                </td>
                {/* clickable-ok: stop-propagation wrapper so Remove does not open the row; it adds no action */}
                <td className="px-3 py-2 text-right" onClick={(event) => event.stopPropagation()}>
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
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroller>
  );
}
