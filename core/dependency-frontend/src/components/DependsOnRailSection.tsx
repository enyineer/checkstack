import React from "react";
import { Link } from "react-router";
import {
  accessApiRef,
  useApi,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  CatalogApi,
  SystemRailSectionsSlot,
  catalogAccess,
  catalogResourceTypes,
  catalogRoutes,
} from "@checkstack/catalog-common";
import { DependencyApi, dependencyAccess } from "@checkstack/dependency-common";

type Props = SlotContext<typeof SystemRailSectionsSlot>;

/**
 * Right-rail "Depends on" list of the system hub: the systems this one
 * depends on (upstream), each linking to its hub. Same gate and query as the
 * Dependencies tab; renders nothing without access or upstream edges.
 */
export const DependsOnRailSection: React.FC<Props> = ({ system }) => {
  const accessApi = useApi(accessApiRef);
  const { allowed: hasMapAccess } = accessApi.useAccess(dependencyAccess.map);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: [system.id],
  });
  const allowed = hasMapAccess || canAccess(system.id);
  const depClient = usePluginClient(DependencyApi);
  const catalogClient = usePluginClient(CatalogApi);
  const { data } = depClient.getDependencies.useQuery(
    { systemId: system.id, direction: "both" },
    { enabled: allowed },
  );
  const upstream = (data?.dependencies ?? []).filter(
    (dep) => dep.sourceSystemId === system.id,
  );
  const { data: systemsData } = catalogClient.getSystems.useQuery(
    {},
    { enabled: allowed && upstream.length > 0 },
  );

  if (!allowed || upstream.length === 0) return null;
  const names = new Map(
    (systemsData?.systems ?? []).map((item) => [item.id, item.name]),
  );

  return (
    <ul className="space-y-1" data-testid="system-rail-depends-on">
      {upstream.map((dep) => (
        <li key={dep.id}>
          <Link
            to={resolveRoute(catalogRoutes.routes.systemDetail, {
              systemId: dep.targetSystemId,
            })}
            className="text-sm text-foreground hover:underline"
          >
            {names.get(dep.targetSystemId) ?? "Unknown system"}
          </Link>
        </li>
      ))}
    </ul>
  );
};
