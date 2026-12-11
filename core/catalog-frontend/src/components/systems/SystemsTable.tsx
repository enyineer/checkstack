import React, { useMemo } from "react";
import { Link } from "react-router";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { FollowButton } from "@checkstack/notification-frontend";
import { resolveRoute } from "@checkstack/common";
import {
  catalogResourceTypes,
  catalogGroupTarget,
  catalogRoutes,
  catalogSystemTarget,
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
 * Signed-in users get the same compact Follow button per system as the grouped
 * view, and one per group chip in the Groups column, so systems and groups can
 * be followed from either layout. The page wraps the table in a
 * `FollowStatesProvider`, so the buttons share one request.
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
    <div className="overflow-clip rounded-md border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {showStatus && <TableHead className="w-32">Status</TableHead>}
            <TableHead>Name</TableHead>
            <TableHead>Groups</TableHead>
            {ownership.canReadTeams && <TableHead>Team</TableHead>}
            <TableHead>Signals</TableHead>
            <TableHead className="w-36">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ system, status, groups }) => (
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
                {groups.length > 0 ? (
                  <ul className="flex flex-wrap items-center gap-1">
                    {groups.map((group) => (
                      // One chip per group: the name and its Follow button
                      // never wrap apart.
                      <li
                        key={group.id}
                        className="inline-flex h-6 items-center gap-0.5 whitespace-nowrap rounded border border-border bg-card pl-2 text-xs"
                      >
                        <span className="max-w-32 truncate">{group.name}</span>
                        <FollowButton
                          target={catalogGroupTarget}
                          resourceKey={group.id}
                          label={group.name}
                          compact
                          className="size-5 [&_svg]:size-3"
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  "-"
                )}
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
              <TableCell>
                <div className="flex items-center justify-end gap-1">
                  <FollowButton
                    target={catalogSystemTarget}
                    resourceKey={system.id}
                    label={system.name}
                    compact
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onPreview(system.id)}
                    aria-label={`Preview ${system.name}`}
                  >
                    Preview
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};
