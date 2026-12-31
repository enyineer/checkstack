import React from "react";
import { Link } from "react-router";
import {
  ExtensionComponent,
  readyData,
  usePluginClient,
  useSlotExtensions,
  type GatedRead,
} from "@checkstack/frontend-api";
import { resolveRoute, resolveText, NO_TEAM_LABEL } from "@checkstack/common";
import {
  CatalogApi,
  catalogResourceTypes,
  catalogRoutes,
  SystemRailSectionsSlot,
  type System,
  type SystemSituation,
} from "@checkstack/catalog-common";
import { ownershipPhrase, useResourcesManagedBy } from "@checkstack/auth-frontend";
import {
  QueryErrorState,
  cn,
  Panel,
  StatusRow,
  Skeleton,
  formatRelativeTime,
  statusMetaText,
  formatDateTime,
  standaloneLinkClass,
} from "@checkstack/ui";
import { ownerLineState, railContacts } from "./systemRail.logic";
import { reachIncomplete } from "./situationCoverage.logic";

const RailSection: React.FC<{
  title: string;
  children: React.ReactNode;
  /**
   * A contributed section whose body renders nothing (e.g. "Depends on" for a
   * system without upstream dependencies) hides its heading too, instead of
   * leaving a title with nothing under it.
   */
  hideWhenEmpty?: boolean;
}> = ({ title, children, hideWhenEmpty = false }) => (
  <section
    className={cn(
      "space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0",
      hideWhenEmpty && "[&:has(>div:empty)]:hidden",
    )}
  >
    <h2 className="text-sm font-semibold text-foreground">{title}</h2>
    {children}
  </section>
);

const Muted: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

/** The team(s) that look after the system (their real role), plus the contacts in their stored order. */
const OwnerSection: React.FC<{ system: System }> = ({ system }) => {
  const client = usePluginClient(CatalogApi);
  const resourceIds = React.useMemo(() => [system.id], [system.id]);
  const ownership = useResourcesManagedBy({
    resourceType: catalogResourceTypes.system,
    resourceIds,
  });
  const current = ownership.getOwnership(system.id);
  const phrase = ownershipPhrase({
    ownership: current && { kind: current.summary.kind, teams: current.teams },
  });
  // "No team" is only claimed after a successful read: a viewer who cannot
  // read teams must not be told a team-owned system has no team.
  const ownerState = ownerLineState({
    canReadTeams: ownership.canReadTeams,
    loading: ownership.loading,
    hasOwnership: current !== undefined,
    hasOwnerPhrase: phrase !== undefined,
  });
  // Contacts carry PII and need a signed-in caller (the gate is derived from
  // the procedure's `authenticated` user type, so guests never call it).
  const contactsRead = client.listSystemContacts.useGatedQuery({
    systemId: system.id,
  });
  // No "no contacts" claim is made: a missing list just shows no people, and
  // a failed read says so below.
  const people = railContacts(readyData(contactsRead) ?? []);
  return (
    <RailSection title="Owner and contacts">
      {ownerState === "loading" && <Skeleton className="h-4 w-1/2" />}
      {ownerState === "owned" && phrase && (
        <p className="text-sm text-foreground">{phrase.text}</p>
      )}
      {ownerState === "unowned" && <Muted>{NO_TEAM_LABEL}</Muted>}
      {people.length > 0 && (
        <ul className="space-y-1">
          {people.map((person) => (
            <li key={person.id} className="flex min-w-0 items-baseline gap-2 text-sm">
              {person.email ? (
                <a
                  href={`mailto:${person.email}`}
                  className={cn(standaloneLinkClass, "truncate")}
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
      {contactsRead.state === "error" && (
        <QueryErrorState compact error={contactsRead.error} resource="the contacts" onRetry={() => void contactsRead.refetch()} />
      )}
    </RailSection>
  );
};

/** Downstream systems and status page components this system affects. */
const DownstreamSection: React.FC<{
  situationRead: GatedRead<SystemSituation>;
  now: Date;
}> = ({ situationRead, now }) => {
  // A caller who may not read the situation sees no section at all.
  if (situationRead.state === "denied" || situationRead.state === "idle") {
    return null;
  }
  if (situationRead.state === "error") {
    return (
      <RailSection title="Used by">
        <QueryErrorState compact error={situationRead.error} resource="the systems that use this one" onRetry={() => void situationRead.refetch()} />
      </RailSection>
    );
  }
  if (situationRead.state === "loading") {
    return (
      <RailSection title="Used by">
        <Skeleton className="h-4 w-2/3" />
      </RailSection>
    );
  }
  const situation = situationRead.data;
  const { hiddenDownstreamCount, statusPageComponents } = situation.reach;
  const downstream = situation.reach.downstream;
  const { failedSources } = situation.coverage;
  // A source of this list did not answer: an empty list is not "nothing".
  const incomplete = reachIncomplete({ failedSources });
  const empty =
    downstream.length === 0 &&
    hiddenDownstreamCount === 0 &&
    statusPageComponents.length === 0;
  return (
    <RailSection title="Used by">
      {empty && !incomplete && <Muted>Nothing depends on this system</Muted>}
      {incomplete && <Muted>This list may be incomplete.</Muted>}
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
                  className={standaloneLinkClass}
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
              meta={component.published ? "published" : "draft"}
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
  const read = client.getSystemActivity.useGatedQuery({
    systemId,
    limit: 8,
  });
  // Hidden for a caller who may not read the activity feed.
  if (read.state === "denied" || read.state === "idle") return null;
  const data = read.state === "ready" ? read.data : undefined;
  return (
    <RailSection title="Recent changes">
      {read.state === "loading" && <Skeleton className="h-4 w-3/4" />}
      {read.state === "error" && (
        <QueryErrorState compact error={read.error} resource="the recent changes" onRetry={() => void read.refetch()} />
      )}
      {data && data.items.length === 0 && <Muted>No recent changes</Muted>}
      {data && data.items.length > 0 && (
        <ol className="space-y-1.5">
          {data.items.map((item) => (
            <StatusRow
              key={item.id}
              status={item.status}
              title={`${item.title}${item.actor ? ` · ${item.actor}` : ""} · ${formatDateTime(item.at)}`}
              label={
                item.href ? (
                  <Link to={item.href} className={standaloneLinkClass}>
                    {item.title}
                  </Link>
                ) : (
                  item.title
                )
              }
              meta={formatRelativeTime(item.at, { now })}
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

/** Open sections domain plugins contribute to the situation (generic rows). */
const ContributedSections: React.FC<{
  situation: SystemSituation | undefined;
  now: Date;
}> = ({ situation, now }) => (
  <>
    {(situation?.sections ?? []).map((section) => (
      <RailSection key={section.id} title={section.title}>
        {section.items.length === 0 && (section.hiddenCount ?? 0) === 0 && (
          <Muted>Nothing to show</Muted>
        )}
        {section.items.length > 0 && (
          <ul className="space-y-1.5">
            {section.items.map((item) => (
              <StatusRow
                key={item.id}
                status={item.status ?? null}
                title={item.detail ? `${item.label} · ${item.detail}` : item.label}
                label={
                  item.href ? (
                    <Link to={item.href} className={standaloneLinkClass}>
                      {item.label}
                    </Link>
                  ) : (
                    item.label
                  )
                }
                meta={
                  item.status
                    ? statusMetaText({
                        status: item.status,
                        since: item.since ?? null,
                        now,
                      })
                    : (item.detail ?? "")
                }
              />
            ))}
          </ul>
        )}
        {(section.hiddenCount ?? 0) > 0 && (
          <Muted>{section.hiddenCount} more hidden by your permissions</Muted>
        )}
      </RailSection>
    ))}
  </>
);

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
        <RailSection
          key={extension.id}
          title={resolveText(extension.metadata?.title ?? "")}
          hideWhenEmpty
        >
          <div className="min-w-0 empty:hidden">
            <ExtensionComponent
              extension={extension}
              context={{ system, situation }}
            />
          </div>
        </RailSection>
      ))}
    </>
  );
};

/**
 * The hub's right rail (Overview only): owner and contacts, extra sections
 * from `SystemRailSectionsSlot` (dependency-frontend adds "Depends on", oncall-frontend adds "On call"),
 * affected downstream, recent changes. Opaque surface, no shadow.
 */
export const SystemRail: React.FC<{
  system: System;
  /** The hub's situation read (shared with the header and banner). */
  situationRead: GatedRead<SystemSituation>;
  now: Date;
}> = ({ system, situationRead, now }) => (
  <Panel
    as="aside"
    padding="lg"
    aria-label="System context"
    data-nav-ok="context panel (owner, downstream, changes), not a navigation column"
    className="h-fit space-y-3"
  >
    <OwnerSection system={system} />
    <RailExtensions system={system} situation={readyData(situationRead)} />
    <DownstreamSection situationRead={situationRead} now={now} />
    <ContributedSections situation={readyData(situationRead)} now={now} />
    <RecentChangesSection systemId={system.id} now={now} />
  </Panel>
);
