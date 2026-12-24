import React, { useMemo } from "react";
import { Link } from "react-router";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { FollowButton } from "@checkstack/notification-frontend";
import { resolveRoute, NO_TEAM_LABEL } from "@checkstack/common";
import {
  catalogResourceTypes,
  catalogRoutes,
  catalogSystemTarget,
  SystemStateBadgesSlot,
} from "@checkstack/catalog-common";
import { ownershipPhrase, useResourcesManagedBy } from "@checkstack/auth-frontend";
import {
  Button,
  Panel,
  cn,
  linkClass,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useIsMobile,
  NoValue,
} from "@checkstack/ui";
import { GroupList } from "./GroupList";
import type { SystemsTableRow } from "./systemsTable.logic";

/**
 * The Systems table: status glyph and word, name (links to the hub), groups,
 * team (with its role) and the plugin state badges (`SystemStateBadgesSlot`, fed by the
 * bulk providers of `CatalogBrowseDataBoundarySlot`, so rows issue no
 * per-row request). "Preview" opens the drawer without leaving the list.
 * Signed-in users get the same compact Follow button per system as the grouped
 * view. The page wraps the table in a `FollowStatesProvider`, so the buttons
 * share one request.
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

  const isMobile = useIsMobile();

  // Phone: one card per system (a table with six columns clips its actions off
  // screen). Name and status lead; groups, team and what needs attention wrap below.
  if (isMobile) {
    return (
      <ul className="space-y-2" data-testid="systems-cards">
        {rows.map(({ system, status, groups }) => {
          const team = ownership.canReadTeams ? teamsOf(system.id) : undefined;
          return (
            <Panel
              as="li"
              key={system.id}
              data-testid="systems-table-row"
              className="space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {showStatus && <StatusBadge status={status} size="sm" />}
                  </div>
                  <Link
                    to={resolveRoute(catalogRoutes.routes.systemDetail, {
                      systemId: system.id,
                    })}
                    className={cn("mt-1 block break-words font-medium", linkClass)}
                  >
                    {system.name}
                  </Link>
                  {system.description && (
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {system.description}
                    </p>
                  )}
                </div>
                <FollowButton
                  target={catalogSystemTarget}
                  resourceKey={system.id}
                  label={system.name}
                  compact
                />
              </div>
              {groups.length > 0 && <GroupList groups={groups} />}
              {team && (
                <p className="text-xs text-muted-foreground">Owning team: {team}</p>
              )}
              <div className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                <ExtensionSlot
                  slot={SystemStateBadgesSlot}
                  context={{
                    system,
                    resolvedStatus: status,
                    statusShown: showStatus,
                  }}
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onPreview(system.id)}
                aria-label={`Preview ${system.name}`}
              >
                Preview
              </Button>
            </Panel>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="overflow-clip rounded-md border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {showStatus && <TableHead className="w-32">Status</TableHead>}
            <TableHead>Name</TableHead>
            <TableHead>Groups</TableHead>
            {ownership.canReadTeams && <TableHead>Owning team</TableHead>}
            <TableHead>Needs attention</TableHead>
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
                  className={cn("font-medium", linkClass)}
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
                  <GroupList groups={groups} />
                ) : (
                  <NoValue />
                )}
              </TableCell>
              {ownership.canReadTeams && (
                <TableCell className="text-sm text-muted-foreground">
                  {teamsOf(system.id) || (
                    <NoValue word={ownership.getOwnership(system.id) ? NO_TEAM_LABEL : undefined} />
                  )}
                </TableCell>
              )}
              <TableCell>
                {/* An empty cell shows the same "-" as the other columns. */}
                <div className="flex items-center gap-1 text-sm text-muted-foreground empty:after:content-['-']">
                  <ExtensionSlot
                    slot={SystemStateBadgesSlot}
                    context={{
                      system,
                      resolvedStatus: status,
                      statusShown: showStatus,
                    }}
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
