import React from "react";
import { Link } from "react-router";
import {
  ExtensionComponent,
  accessApiRef,
  useApi,
  useGlobalScopeOptional,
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
import {
  StatusRow,
  Skeleton,
  formatCompactSpan,
  statusMetaText,
} from "@checkstack/ui";
import {
  TriageApi,
  triageAccess,
  verdictsFromGroups,
} from "@checkstack/triage-common";
import { downstreamWithVerdicts, railContacts } from "./systemRail.logic";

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
const DownstreamSection: React.FC<{
  situation: SystemSituation | undefined;
  now: Date;
}> = ({ situation, now }) => {
  // The hub reports each downstream system's check health; overlay the triage
  // verdict (one batched read for all of them) so the status is the ONE system
  // status the Systems list shows.
  const accessApi = useApi(accessApiRef);
  const triageClient = usePluginClient(TriageApi);
  const triageRead = accessApi.useAccess(triageAccess.issues);
  const globalScope = useGlobalScopeOptional();
  const downstreamIds = React.useMemo(
    () => (situation?.reach.downstream ?? []).map((item) => item.systemId),
    [situation],
  );
  const { data: issuesData } = triageClient.getIssues.useQuery(
    {
      systemIds: downstreamIds,
      environmentId: globalScope?.environmentId ?? null,
      includeAcknowledged: true,
      includeSnoozed: true,
    },
    { enabled: triageRead.allowed && downstreamIds.length > 0 },
  );
  const downstreamItems = React.useMemo(
    () =>
      downstreamWithVerdicts({
        items: situation?.reach.downstream ?? [],
        verdicts: issuesData
          ? verdictsFromGroups({ groups: issuesData.groups })
          : undefined,
      }),
    [situation, issuesData],
  );
  if (!situation) {
    return (
      <RailSection title="Affected downstream">
        <Skeleton className="h-4 w-2/3" />
      </RailSection>
    );
  }
  const { hiddenDownstreamCount, statusPageComponents } = situation.reach;
  const downstream = downstreamItems;
  const empty =
    downstream.length === 0 &&
    hiddenDownstreamCount === 0 &&
    statusPageComponents.length === 0;
  return (
    <RailSection title="Affected downstream">
      {empty && <Muted>Nothing depends on this system</Muted>}
      {downstream.length > 0 && (
        <ul className="space-y-1.5">
          {downstream.map((item) => (
            <StatusRow
              key={item.systemId}
              status={item.status}
              title={
                item.depth > 1
                  ? `${item.name} (${item.depth - 1} ${item.depth === 2 ? "hop" : "hops"} away)`
                  : item.name
              }
              label={
                <Link
                  to={resolveRoute(catalogRoutes.routes.systemDetail, {
                    systemId: item.systemId,
                  })}
                  className="hover:underline"
                >
                  {item.name}
                </Link>
              }
              meta={statusMetaText({
                status: item.status,
                since: item.since,
                now,
              })}
            />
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
        <ul className="space-y-1.5">
          {statusPageComponents.map((component) => (
            <StatusRow
              key={`${component.statusPageId}:${component.label}`}
              label={`${component.label} on ${component.statusPageName}`}
              title={`${component.label} on ${component.statusPageName}`}
              meta={component.published ? "public" : "draft"}
            />
          ))}
        </ul>
      )}
    </RailSection>
  );
};

/** The newest entries of `catalog.getSystemActivity`, one compact line each. */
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
            <StatusRow
              key={item.id}
              status={item.status}
              title={`${item.title}${item.actor ? ` · ${item.actor}` : ""} · ${item.at.toLocaleString()}`}
              label={
                item.href ? (
                  <Link to={item.href} className="hover:underline">
                    {item.title}
                  </Link>
                ) : (
                  item.title
                )
              }
              meta={formatCompactSpan({ from: item.at, now })}
            />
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
    <DownstreamSection situation={situation} now={now} />
    <RecentChangesSection systemId={system.id} now={now} />
  </aside>
);
