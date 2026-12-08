import React from "react";
import { Link } from "react-router";
import {
  ExtensionComponent,
  useApi,
  usePluginClient,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  CatalogApi,
  catalogResourceTypes,
  catalogRoutes,
  SystemRailSectionsSlot,
  type System,
  type SystemSituation,
} from "@checkstack/catalog-common";
import { useResourcesManagedBy } from "@checkstack/auth-frontend";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { StatusGlyph, Skeleton, formatCompactAgo } from "@checkstack/ui";
import { railContacts } from "./systemRail.logic";

const RailSection: React.FC<{
  title: string;
  children: React.ReactNode;
}> = ({ title, children }) => (
  <section className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
    <h2 className="text-sm font-semibold text-foreground">{title}</h2>
    {children}
  </section>
);

const Muted: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

/** Owner team(s) from the ReBAC owner grant, plus contacts (on-call first). */
const OwnerSection: React.FC<{ system: System }> = ({ system }) => {
  const client = usePluginClient(CatalogApi);
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const resourceIds = React.useMemo(() => [system.id], [system.id]);
  const ownership = useResourcesManagedBy({
    resourceType: catalogResourceTypes.system,
    resourceIds,
  });
  const owners = ownership.getOwnership(system.id)?.teamNames ?? [];
  // Contacts carry PII and need a signed-in caller.
  const { data: contacts } = client.getSystemContacts.useQuery(
    { systemId: system.id },
    { enabled: !!session },
  );
  const people = railContacts(contacts ?? []);
  return (
    <RailSection title="Owner and on-call">
      {owners.length > 0 ? (
        <p className="text-sm text-foreground">Owned by {owners.join(", ")}</p>
      ) : (
        <Muted>No owning team</Muted>
      )}
      {people.length > 0 && (
        <ul className="space-y-1">
          {people.map((person) => (
            <li key={person.id} className="flex min-w-0 items-baseline gap-2 text-sm">
              {person.email ? (
                <a
                  href={`mailto:${person.email}`}
                  className="truncate text-link hover:underline"
                >
                  {person.name}
                </a>
              ) : (
                <span className="truncate">{person.name}</span>
              )}
              {person.label && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {person.label}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </RailSection>
  );
};

/** Downstream systems and status page components this system affects. */
const DownstreamSection: React.FC<{ situation: SystemSituation | undefined }> = ({
  situation,
}) => {
  if (!situation) {
    return (
      <RailSection title="Affected downstream">
        <Skeleton className="h-4 w-2/3" />
      </RailSection>
    );
  }
  const { downstream, hiddenDownstreamCount, statusPageComponents } =
    situation.reach;
  const empty =
    downstream.length === 0 &&
    hiddenDownstreamCount === 0 &&
    statusPageComponents.length === 0;
  return (
    <RailSection title="Affected downstream">
      {empty && <Muted>Nothing depends on this system</Muted>}
      {downstream.length > 0 && (
        <ul className="space-y-1">
          {downstream.map((item) => (
            <li key={item.systemId} className="flex min-w-0 items-center gap-2 text-sm">
              <StatusGlyph status={item.status} size={8} />
              <Link
                to={resolveRoute(catalogRoutes.routes.systemDetail, {
                  systemId: item.systemId,
                })}
                className="truncate text-foreground hover:underline"
              >
                {item.name}
              </Link>
              {item.depth > 1 && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  via {item.depth - 1} {item.depth === 2 ? "hop" : "hops"}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {hiddenDownstreamCount > 0 && (
        <Muted>
          {hiddenDownstreamCount} more{" "}
          {hiddenDownstreamCount === 1 ? "system" : "systems"} you cannot see
        </Muted>
      )}
      {statusPageComponents.length > 0 && (
        <ul className="space-y-1">
          {statusPageComponents.map((component) => (
            <li
              key={`${component.statusPageId}:${component.label}`}
              className="text-sm text-foreground"
            >
              {component.label}{" "}
              <span className="text-muted-foreground">
                on {component.statusPageName}
                {component.published ? " · public" : " · draft"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </RailSection>
  );
};

/** The newest entries of `catalog.getSystemActivity`. */
const RecentChangesSection: React.FC<{ systemId: string; now: Date }> = ({
  systemId,
  now,
}) => {
  const client = usePluginClient(CatalogApi);
  const { data, isLoading } = client.getSystemActivity.useQuery({
    systemId,
    limit: 8,
  });
  return (
    <RailSection title="Recent changes">
      {isLoading && <Skeleton className="h-4 w-3/4" />}
      {data && data.items.length === 0 && <Muted>No recent changes</Muted>}
      {data && data.items.length > 0 && (
        <ol className="space-y-1.5">
          {data.items.map((item) => (
            <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-sm">
              <span className="pt-1">
                {item.status ? (
                  <StatusGlyph status={item.status} size={8} />
                ) : (
                  <span className="inline-block h-2 w-2" aria-hidden />
                )}
              </span>
              <span className="min-w-0">
                {item.href ? (
                  <Link to={item.href} className="text-foreground hover:underline">
                    {item.title}
                  </Link>
                ) : (
                  <span className="text-foreground">{item.title}</span>
                )}
                <span className="block font-mono text-xs text-muted-foreground numeric">
                  {formatCompactAgo({ from: item.at, now })}
                  {item.actor ? ` · ${item.actor}` : ""}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {data && data.coverage.inaccessibleSources.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Some sources are hidden by your permissions.
        </p>
      )}
    </RailSection>
  );
};

/** `SystemRailSectionsSlot` sections, by `order`, each under its title. */
const RailExtensions: React.FC<{
  system: System;
  situation: SystemSituation | undefined;
}> = ({ system, situation }) => {
  const extensions = useSlotExtensions(SystemRailSectionsSlot);
  const ordered = extensions.toSorted(
    (a, b) => (a.metadata?.order ?? 0) - (b.metadata?.order ?? 0),
  );
  return (
    <>
      {ordered.map((extension) => (
        <RailSection key={extension.id} title={extension.metadata?.title ?? ""}>
          <ExtensionComponent
            extension={extension}
            context={{ system, situation }}
          />
        </RailSection>
      ))}
    </>
  );
};

/**
 * The hub's right rail (Overview only): owner and on-call, extra sections
 * from `SystemRailSectionsSlot` (dependency-frontend adds "Depends on"),
 * affected downstream, recent changes. Opaque surface, no shadow.
 */
export const SystemRail: React.FC<{
  system: System;
  situation: SystemSituation | undefined;
  now: Date;
}> = ({ system, situation, now }) => (
  <aside
    aria-label="System context"
    className="h-fit space-y-3 rounded-md border border-border bg-card p-4"
  >
    <OwnerSection system={system} />
    <RailExtensions system={system} situation={situation} />
    <DownstreamSection situation={situation} />
    <RecentChangesSection systemId={system.id} now={now} />
  </aside>
);
