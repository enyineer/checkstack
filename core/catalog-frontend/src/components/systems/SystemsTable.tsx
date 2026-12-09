import React, { useMemo } from "react";
import { Link } from "react-router";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  catalogResourceTypes,
  catalogRoutes,
  SystemStateBadgesSlot,
} from "@checkstack/catalog-common";
import { ownershipPhrase, useResourcesManagedBy } from "@checkstack/auth-frontend";
import {
  Button,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@checkstack/ui";
import type { SystemsTableRow } from "./systemsTable.logic";

/**
 * The Systems table: status glyph and word, name (links to the hub), groups,
 * team (with its role) and the plugin state badges (`SystemStateBadgesSlot`, fed by the
 * bulk providers of `CatalogBrowseDataBoundarySlot`, so rows issue no
 * per-row request). "Preview" opens the drawer without leaving the list.
 */
export const SystemsTable: React.FC<{
  rows: readonly SystemsTableRow[];
  /** Whether a health source reported (otherwise the status column is hidden). */
  showStatus: boolean;
  onPreview: (systemId: string) => void;
}> = ({ rows, showStatus, onPreview }) => {
  // Owner of every visible row in ONE batched read.
  const resourceIds = useMemo(() => rows.map((row) => row.system.id), [rows]);
  const ownership = useResourcesManagedBy({
    resourceType: catalogResourceTypes.system,
    resourceIds,
  });
  // The teams with their real role ("Test (Editor)"), never a bare "owner".
  const teamsOf = (systemId: string): string | undefined => {
    const current = ownership.getOwnership(systemId);
    return ownershipPhrase({
      ownership: current && { kind: current.summary.kind, teams: current.teams },
    })?.teamsText;
  };

  return (
    <div className="overflow-x-auto rounded-md border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {showStatus && <TableHead className="w-32">Status</TableHead>}
            <TableHead>Name</TableHead>
            <TableHead>Groups</TableHead>
            {ownership.canReadTeams && <TableHead>Team</TableHead>}
            <TableHead>Signals</TableHead>
            <TableHead className="w-24">
              <span className="sr-only">Preview</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ system, status, groupNames }) => (
            <TableRow key={system.id} data-testid="systems-table-row">
              {showStatus && (
                <TableCell>
                  <StatusBadge status={status} size="sm" />
                </TableCell>
              )}
              <TableCell className="max-w-[24rem]">
                <Link
                  to={resolveRoute(catalogRoutes.routes.systemDetail, {
                    systemId: system.id,
                  })}
                  className="font-medium text-foreground hover:underline"
                >
                  {system.name}
                </Link>
                {system.description && (
                  <p className="truncate text-xs text-muted-foreground">
                    {system.description}
                  </p>
                )}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {groupNames.length > 0 ? groupNames.join(", ") : "-"}
              </TableCell>
              {ownership.canReadTeams && (
                <TableCell className="text-sm text-muted-foreground">
                  {teamsOf(system.id) || "-"}
                </TableCell>
              )}
              <TableCell>
                <div className="flex items-center gap-1">
                  <ExtensionSlot
                    slot={SystemStateBadgesSlot}
                    context={{ system, resolvedStatus: status }}
                  />
                </div>
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onPreview(system.id)}
                  aria-label={`Preview ${system.name}`}
                >
                  Preview
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};
