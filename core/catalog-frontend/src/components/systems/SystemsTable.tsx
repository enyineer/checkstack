import React, { useMemo } from "react";
import { Eye } from "lucide-react";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { FollowButton } from "@checkstack/notification-frontend";
import { resolveRoute } from "@checkstack/common";
import {
  catalogResourceTypes,
  catalogRoutes,
  catalogSystemTarget,
  SystemStateBadgesSlot,
} from "@checkstack/catalog-common";
import { ownershipPhrase, useResourcesManagedBy } from "@checkstack/auth-frontend";
import {
  DataTable,
  NoValue,
  StatusBadge,
  teamColumn,
  type ListColumns,
} from "@checkstack/ui";
import { GroupList } from "./GroupList";
import type { SystemsTableRow } from "./systemsTable.logic";

/** For the browser tests: how they find a system in the list. */
const ROW_PROPS: React.HTMLAttributes<HTMLTableRowElement> & { "data-testid": string } = { "data-testid": "systems-table-row" };

/**
 * The Systems list: status, name (links to the hub), groups, owning team (with
 * its role) and what needs attention (`SystemStateBadgesSlot`, fed by the bulk
 * providers of `CatalogBrowseDataBoundarySlot`, so rows issue no per-row
 * request). "Preview" opens the drawer without leaving the list. The page wraps
 * the list in a `FollowStatesProvider`, so the Follow buttons share one request,
 * and filters the rows itself (the same filters drive the grouped view).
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
  const teamsOf = (systemId: string): string[] => {
    const current = ownership.getOwnership(systemId);
    const text = ownershipPhrase({
      ownership: current && { kind: current.summary.kind, teams: current.teams },
    })?.teamsText;
    return text ? [text] : [];
  };

  const columns: ListColumns<SystemsTableRow> = {
    ...(showStatus && {
      status: { cell: ({ status }) => <StatusBadge status={status} size="sm" /> },
    }),
    name: {
      text: ({ system }) => system.name,
      to: ({ system }) =>
        resolveRoute(catalogRoutes.routes.systemDetail, { systemId: system.id }),
      description: ({ system }) => system.description,
    },
    facts: [
      {
        id: "groups",
        header: "Groups",
        priority: "medium",
        card: true,
        width: "12rem",
        cell: ({ groups }) =>
          groups.length > 0 ? <GroupList groups={groups} /> : <NoValue word="No groups" />,
      },
      ...(ownership.canReadTeams
        ? [teamColumn<SystemsTableRow>({ teams: ({ system }) => teamsOf(system.id) })]
        : []),
      {
        id: "attention",
        header: "Needs attention",
        priority: "high",
        card: true,
        width: "10rem",
        cell: ({ system, status }) => (
          // The badges decide themselves whether they show: nothing reads as "-".
          <div className="flex flex-wrap items-center gap-1 text-muted-foreground empty:after:content-['-']">
            <ExtensionSlot
              slot={SystemStateBadgesSlot}
              context={{ system, resolvedStatus: status, statusShown: showStatus }}
            />
          </div>
        ),
      },
    ],
    actions: ({ system }) => ({
      primary: { label: "Preview", icon: Eye, onClick: () => onPreview(system.id) },
      controls: (
        <FollowButton
          target={catalogSystemTarget}
          resourceKey={system.id}
          label={system.name}
          compact
        />
      ),
    }),
  };

  return (
    <DataTable
      data={[...rows]}
      columns={columns}
      noun={{ singular: "system", plural: "systems" }}
      getRowId={({ system }) => system.id}
      // The toolbar above searches, filters and orders both views of the page.
      searchable={false}
      sortable={false}
      getRowProps={() => ROW_PROPS}
    />
  );
};
