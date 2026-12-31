import React from "react";
import { Link } from "react-router";
import { countLabel, resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { Button, Disclosure, standaloneLinkClass } from "@checkstack/ui";
import { addDependencyHref } from "../system-hub.logic";

/**
 * The systems the map leaves out because nothing connects them, as a closed
 * list. Whoever may add a dependency gets the way to do it next to the name.
 */
export const UnconnectedSystems: React.FC<{
  systems: readonly { id: string; name: string }[];
  canManage: (systemId: string) => boolean;
  /** Draw them on the map as well, to connect them by dragging. */
  mapToggle?: { shown: boolean; onToggle: () => void };
}> = ({ systems, canManage, mapToggle }) => {
  if (systems.length === 0) return null;
  return (
    <Disclosure
      label={`${countLabel({ count: systems.length, singular: "system" })} without dependencies`}
    >
      <div className="space-y-2 pt-1">
        {mapToggle && (
          <Button variant="secondary" size="sm" onClick={mapToggle.onToggle}>
            {mapToggle.shown ? "Hide them on the map" : "Show them on the map"}
          </Button>
        )}
        <ul className="grid max-h-60 gap-x-6 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
          {systems.map((system) => (
            <li
              key={system.id}
              className="flex min-w-0 items-center justify-between gap-2 py-1 text-sm"
            >
              <Link
                to={resolveRoute(catalogRoutes.routes.systemDetail, {
                  systemId: system.id,
                })}
                className={`truncate ${standaloneLinkClass}`}
              >
                {system.name}
              </Link>
              {canManage(system.id) && (
                <Button asChild variant="ghost" size="sm">
                  <Link
                    to={addDependencyHref({ systemId: system.id })}
                    aria-label={`Add dependency to ${system.name}`}
                  >
                    Add dependency
                  </Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Disclosure>
  );
};
