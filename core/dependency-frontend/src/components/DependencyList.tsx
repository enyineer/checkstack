import React from "react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { Panel, StatusBadge, linkClass } from "@checkstack/ui";
import { nodeStatusKind } from "./dependencyDisplay.logic";
import type { DependencyListRow } from "./dependencyMap.logic";

/**
 * The dependency map as a list: every connected system, worst first, with
 * what it depends on and what uses it. The view a phone opens with.
 */
export const DependencyList: React.FC<{
  rows: readonly DependencyListRow[];
  nameOf: (systemId: string) => string;
}> = ({ rows, nameOf }) => (
  <ul
    className="grid gap-2 md:grid-cols-2 xl:grid-cols-3"
    data-testid="dependency-list"
  >
    {rows.map((row) => (
      <Panel as="li" key={row.id} className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <SystemLink id={row.id} name={nameOf(row.id)} className="font-medium" />
          <StatusBadge status={nodeStatusKind({ status: row.status })} size="sm" />
        </div>
        <Neighbors label="Depends on" ids={row.dependsOn} nameOf={nameOf} />
        <Neighbors label="Used by" ids={row.usedBy} nameOf={nameOf} />
      </Panel>
    ))}
  </ul>
);

function SystemLink({
  id,
  name,
  className = "",
}: {
  id: string;
  name: string;
  className?: string;
}) {
  return (
    <Link
      to={resolveRoute(catalogRoutes.routes.systemDetail, { systemId: id })}
      className={`break-words ${linkClass} ${className}`}
    >
      {name}
    </Link>
  );
}

function Neighbors({
  label,
  ids,
  nameOf,
}: {
  label: string;
  ids: readonly string[];
  nameOf: (systemId: string) => string;
}) {
  if (ids.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {label}{" "}
      {ids.map((id, index) => (
        <React.Fragment key={id}>
          {index > 0 && ", "}
          <SystemLink id={id} name={nameOf(id)} />
        </React.Fragment>
      ))}
    </p>
  );
}
