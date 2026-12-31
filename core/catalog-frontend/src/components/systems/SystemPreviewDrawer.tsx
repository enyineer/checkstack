import React, { useMemo } from "react";
import { Link } from "react-router";
import {
  accessApiRef,
  useApi,
  useGlobalScopeOptional,
  usePluginClient,
  readyData,
} from "@checkstack/frontend-api";
import { STATUS_WORD, resolveRoute } from "@checkstack/common";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
  catalogRoutes,
  SystemTabIds,
  type System,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import { TriageApi } from "@checkstack/triage-common";
import { ownershipPhrase, useResourcesManagedBy } from "@checkstack/auth-frontend";
import {
  QueryErrorState,
  Button,
  CountPill,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Panel,
  Skeleton,
  StatusBadge,
  Subheading,
  StatusGlyph,
  standaloneLinkClass,
  useNow,
  cn,
  touchTargetSmall,
} from "@checkstack/ui";
import {
  bannerFactLine,
  buildOutageBanner,
  resolveBannerStatus,
} from "../system-hub/outageBanner.logic";
import { SystemResponseActions } from "../system-hub/SystemOutageBanner";
import { pickPrimaryAction } from "../system-hub/systemActions.logic";
import { failingKindLabel, previewFacts, tabCountTitle } from "./systemPreview.logic";
import {
  useSystemHubActions,
  useSystemHubTabs,
} from "../system-hub/useSystemHubTabs";
import { SituationCoverageWarning } from "../system-hub/SituationCoverageWarning";

const DrawerBody: React.FC<{ system: System }> = ({ system }) => {
  const client = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const scope = useGlobalScopeOptional();
  const environmentId = scope?.environmentId ?? null;
  const now = useNow({ intervalMs: 30_000 });
  const situationRead = client.getSystemSituation.useGatedQuery({
    systemId: system.id,
    environmentId,
  });
  // Status, banner and failing list render only from a ready situation; a
  // failure says so (never an empty "nothing failing").
  const situation = readyData(situationRead);
  const resourceIds = useMemo(() => [system.id], [system.id]);
  const ownership = useResourcesManagedBy({
    resourceType: catalogResourceTypes.system,
    resourceIds,
  });
  const currentOwnership = ownership.getOwnership(system.id);
  const phrase = ownershipPhrase({
    ownership: currentOwnership && {
      kind: currentOwnership.summary.kind,
      teams: currentOwnership.teams,
    },
  });
  const { canAccess, loading: manageLoading } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds,
  });
  const input = useMemo(
    (): SystemTabStateInput => ({
      systemId: system.id,
      environmentId,
      canManageSystem: !manageLoading && canAccess(system.id),
    }),
    [system.id, environmentId, manageLoading, canAccess],
  );
  // Tab shortcuts with counts: the same probes as the hub, for this system only.
  const tabs = useSystemHubTabs({ input, systemKey: system.id });
  // The same status and the same next step as the banner on the system page.
  const triageRead = usePluginClient(TriageApi).getIssues.useGatedQuery({
    systemId: system.id,
    environmentId,
    includeAcknowledged: true,
    includeSnoozed: true,
  });
  const triageData = readyData(triageRead);
  const triageGroup = triageData?.groups.find(
    (group) => group.systemId === system.id,
  );
  const status = resolveBannerStatus({
    triageStatus: triageData ? (triageGroup?.status ?? null) : undefined,
    situationStatus: situation?.status,
  });
  const banner = buildOutageBanner({
    status,
    situation,
    issues: triageGroup?.issues,
    now,
  });
  const failing = situation?.failing.slice(0, 3) ?? [];
  const facts = previewFacts({ facts: banner?.facts ?? [], failing });
  const hubActions = useSystemHubActions({ system, situation });
  const primary = banner ? pickPrimaryAction(hubActions.actions) : undefined;
  const tabHref = (tabId: string) =>
    tabId === SystemTabIds.overview
      ? resolveRoute(catalogRoutes.routes.systemDetail, { systemId: system.id })
      : resolveRoute(catalogRoutes.routes.systemTab, {
          systemId: system.id,
          tab: tabId,
        });

  return (
    <div className="space-y-5">
      {tabs.probes}
      {hubActions.probes}
      {situationRead.state === "error" && (
        <QueryErrorState compact error={situationRead.error} resource="the system status" onRetry={() => void situationRead.refetch()} />
      )}
      <SituationCoverageWarning
        failedSources={situation?.coverage.failedSources ?? []}
        sourceLabels={situation?.coverage.sourceLabels}
        failedIssueSources={triageData?.failedSources}
        issueSourceLabels={triageData?.sourceLabels}
      />
      {situationRead.state === "loading" ? (
        <Skeleton className="h-5 w-1/2" />
      ) : (
        situation && (
          <div className="space-y-1">
            <StatusBadge status={status ?? situation.status} />
            {situation.environments.length > 0 && (
              <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                {situation.environments.map((environment) => (
                  <span
                    key={environment.environmentId}
                    className="inline-flex items-center gap-1.5"
                  >
                    <StatusGlyph
                      status={environment.status}
                      size={8}
                      label={STATUS_WORD[environment.status]}
                    />
                    {environment.name}
                  </span>
                ))}
              </p>
            )}
          </div>
        )
      )}

      {facts.length > 0 && (
        <Panel surface="inset" className="space-y-1 text-sm">
          {facts.map((fact) => (
            <p
              key={fact.id}
              className={
                fact.id === "since"
                  ? "font-medium text-foreground numeric"
                  : "text-muted-foreground numeric"
              }
            >
              {bannerFactLine({ fact })}
            </p>
          ))}
        </Panel>
      )}

      {failing.length > 0 && (
        <section className="space-y-1.5" aria-label="What is wrong">
          <Subheading headingLevel={3}>What is wrong</Subheading>
          <ul className="space-y-1">
            {failing.map((item) => (
              <li
                key={`${item.sourceId}:${item.id}`}
                className="flex items-start gap-2 text-sm"
              >
                <span className="mt-1.5 shrink-0">
                  <StatusGlyph status={item.status} size={8} />
                </span>
                <span className="min-w-0 break-words">
                  <span className="text-muted-foreground">
                    {failingKindLabel({ kind: item.kind })}:{" "}
                  </span>
                  {item.href ? (
                    <Link to={item.href} className={standaloneLinkClass}>
                      {item.name}
                    </Link>
                  ) : (
                    <span>{item.name}</span>
                  )}
                  {item.lastResult && (
                    <span className="block text-xs text-muted-foreground">
                      {item.lastResult}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {phrase && <p className="text-sm text-foreground">{phrase.text}</p>}

      <nav aria-label="System tabs" data-nav-ok="drawer tab links" className="flex flex-wrap gap-2">
        {tabs.items
          .filter((item) => item.id !== SystemTabIds.overview)
          .map((item) => (
            <Link
              key={item.id}
              to={tabHref(item.id)}
              className={cn("inline-flex items-center gap-1.5 rounded border border-border bg-card px-2 py-1 text-sm text-foreground hover:bg-hover", touchTargetSmall)}
            >
              {item.label}
              {item.count && (
                <span
                  title={tabCountTitle({
                    total: item.count.total,
                    problems: item.count.problems,
                  })}
                >
                  <CountPill
                    total={item.count.total}
                    problems={item.count.problems}
                  />
                </span>
              )}
            </Link>
          ))}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        {banner && (
          <SystemResponseActions
            systemId={system.id}
            acknowledgement={triageGroup?.acknowledgement}
            triageAvailable={triageRead.allowed}
            primary={primary}
            onSelectAction={hubActions.select}
          />
        )}
        <Button asChild size="sm" variant={primary ? "secondary" : "primary"}>
          <Link to={tabHref(SystemTabIds.overview)}>Open system</Link>
        </Button>
      </div>
    </div>
  );
};

/**
 * Right-hand preview of one system from the Systems table (`?preview=<id>`,
 * so it is deep-linkable and Back closes it): status, banner facts, the top
 * failing items, owner and tab shortcuts with counts. Opaque sheet surface.
 */
export const SystemPreviewDrawer: React.FC<{
  system: System | undefined;
  onClose: () => void;
}> = ({ system, onClose }) => (
  <Sheet open={system !== undefined} onOpenChange={(open) => !open && onClose()}>
    <SheetContent size="md">
      {system && (
        <>
          <SheetHeader>
            <SheetTitle>{system.name}</SheetTitle>
            <SheetDescription>
              {system.description || "No description provided"}
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <DrawerBody system={system} />
          </SheetBody>
        </>
      )}
    </SheetContent>
  </Sheet>
);
