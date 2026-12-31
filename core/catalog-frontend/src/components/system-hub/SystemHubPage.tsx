import React, { useEffect, useMemo, useRef } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowRight, Sparkles } from "lucide-react";
import {
  isObjectMissing,
  accessApiRef,
  ExtensionComponent,
  ShellRightPanelSlot,
  useApi,
  useBreadcrumbInsert,
  useBreadcrumbLabel,
  useDeclarePageSubjects,
  useGlobalScopeOptional,
  usePluginClient,
  readyData,
  useSlotExtensions,
  type GatedRead,
} from "@checkstack/frontend-api";
import { PUBLIC_GATE, STATUS_WORD, resolveRoute, resolveText } from "@checkstack/common";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
  catalogRoutes,
  catalogSystemTarget,
  SystemTabIds,
  type System,
  type SystemSituation,
  type SystemTabContext,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import { TriageApi } from "@checkstack/triage-common";
import { useProvenanceLock } from "@checkstack/gitops-frontend";
import {
  ownershipPhrase,
  useResourcesManagedBy,
} from "@checkstack/auth-frontend";
import { FollowButton } from "@checkstack/notification-frontend";
import {
  Button,
  NotFound,
  PageLayout,
  QueryErrorState,
  RefreshFailedNotice,
  Skeleton,
  StatusGlyph,
  Tabs,
  useNow,
  formatClockTime,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import { resolveActiveTab, tabIntentFromSearch } from "./systemHubTabs.logic";
import {
  buildOutageBanner,
  resolveBannerStatus,
} from "./outageBanner.logic";
import {
  findEmptyStateAction,
  pickPrimaryAction,
  type ReportedAction,
} from "./systemActions.logic";
import {
  buildSituationSummary,
  groupCrumb,
  pickFocusedSection,
} from "./hubPage.logic";
import { SituationCoverageWarning } from "./SituationCoverageWarning";
import { SystemTabEmptyState } from "./SystemTabEmptyState";
import { useSystemHubActions, useSystemHubTabs } from "./useSystemHubTabs";
import { SystemOutageBanner } from "./SystemOutageBanner";
import { SystemActionsMenu, type BuiltInMenuItem } from "./SystemActionsMenu";
import { SystemOverviewTab } from "./SystemOverviewTab";
import { SystemRail } from "./SystemRail";
import { SystemSettingsTab } from "./SystemSettingsTab";

/** The Assistant panel id the shell keeps in `?panel=` (ai-frontend). */
const ASSISTANT_PANEL_ID = "assistant";

/** "Looked after by Payments (Editor) · production ◆ Down · staging ■ Up". */
const MetaLine: React.FC<{
  system: System;
  situation: SystemSituation | undefined;
}> = ({ system, situation }) => {
  const resourceIds = useMemo(() => [system.id], [system.id]);
  const ownership = useResourcesManagedBy({
    resourceType: catalogResourceTypes.system,
    resourceIds,
  });
  const current = ownership.getOwnership(system.id);
  const phrase = ownershipPhrase({
    ownership: current && { kind: current.summary.kind, teams: current.teams },
  });
  const environments = situation?.environments ?? [];
  if (!phrase && environments.length === 0) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {phrase && <span>{phrase.text}</span>}
      {environments.map((environment) => (
        <span key={environment.environmentId} className="inline-flex items-center gap-1.5">
          {environment.name}
          <StatusGlyph status={environment.status} size={8} />
          <span>{STATUS_WORD[environment.status]}</span>
        </span>
      ))}
    </span>
  );
};

/** Opens the Assistant panel on this page. On a phone it is an icon, so the header stays one row. */
const AskAssistantButton: React.FC = () => {
  const panels = useSlotExtensions(ShellRightPanelSlot);
  const [, setSearchParams] = useSearchParams();
  const available = panels.some(
    (panel) => panel.metadata?.id === ASSISTANT_PANEL_ID,
  );
  if (!available) return null;
  return (
    <Button
      variant="secondary"
      aria-label="Ask the assistant"
      className="max-sm:w-11 max-sm:px-0"
      onClick={() =>
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.set("panel", ASSISTANT_PANEL_ID);
          return next;
        })
      }
    >
      <Sparkles className="size-4 sm:mr-1.5" aria-hidden />
      <span className="max-sm:hidden">Ask the assistant</span>
    </Button>
  );
};

/** The hub once the system is loaded. */
const SystemHub: React.FC<{
  system: System;
  systemRead: GatedRead<unknown>;
  requestedTab: string | undefined;
}> = ({
  system,
  systemRead,
  requestedTab,
}) => {
  const catalogClient = usePluginClient(CatalogApi);
  const triageClient = usePluginClient(TriageApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const scope = useGlobalScopeOptional();
  const environmentId = scope?.environmentId ?? null;
  const now = useNow({ intervalMs: 30_000 });

  // Can the caller manage THIS system (global rule or a team grant on it)?
  const { canAccess, loading: manageLoading } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: [system.id],
  });
  const canManageSystem = !manageLoading && canAccess(system.id);
  const { isLocked, provenance } = useProvenanceLock({
    kind: "System",
    entityId: system.id,
  });

  const situationRead = catalogClient.getSystemSituation.useGatedQuery({
    systemId: system.id,
    environmentId,
  });
  // Enrichment of the header, banner and tabs: without a ready situation they
  // show no status (never "healthy"); a failed read is reported below.
  const situation = readyData(situationRead);
  // The follow menu can narrow a follow to some of the system's environments.
  const followEnvironments = useMemo(
    () =>
      (situation?.environments ?? []).map((environment) => ({
        id: environment.environmentId,
        label: environment.name,
      })),
    [situation?.environments],
  );

  // Systems > group > system: the first group by browse order (a system may
  // belong to several; the crumb names one stable choice).
  // A breadcrumb only: no ready groups = no group crumb.
  const groups = readyData(
    catalogClient.listSystemGroups.useGatedQuery({ systemId: system.id }),
  );
  // The crumb links to the Systems list filtered to the group; further groups
  // show as a "+N" menu.
  const crumb = groupCrumb({
    groups,
    systemsPath: resolveRoute(catalogRoutes.routes.home),
  });
  useBreadcrumbInsert({ crumbs: crumb ? [crumb] : [] });

  // Banner state comes from triage (PLAN D10), when the caller may read it.
  // Gate-fused: a caller who may not read triage gets the situation status.
  const triageRead = triageClient.getIssues.useGatedQuery({
    systemId: system.id,
    environmentId,
    includeAcknowledged: true,
    includeSnoozed: true,
  });
  const triageData = readyData(triageRead);
  const triageGroup = triageData?.groups.find(
    (group) => group.systemId === system.id,
  );
  // Undefined (no triage answer: denied, loading or failed) falls back to the
  // situation status; never to "no issues".
  const triageStatus = triageData ? (triageGroup?.status ?? null) : undefined;
  const status = resolveBannerStatus({
    triageStatus,
    situationStatus: situation?.status,
  });
  const banner = buildOutageBanner({
    status,
    situation,
    issues: triageGroup?.issues,
    now,
  });

  // The Assistant panel and Recent read what this page is about, with a short
  // line on the situation (a hint the Assistant confirms with its tools).
  const situationSummary = buildSituationSummary({
    status,
    situation,
    formatTime: (date) => formatClockTime({ value: date }),
  });
  useDeclarePageSubjects([
    {
      resourceType: catalogResourceTypes.system,
      id: system.id,
      label: system.name,
      ...(situationSummary ? { summary: situationSummary } : {}),
    },
  ]);

  // Tabs: one probe per contributed tab / section, stable input.
  const input = useMemo(
    (): SystemTabStateInput => ({
      systemId: system.id,
      environmentId,
      canManageSystem,
    }),
    [system.id, environmentId, canManageSystem],
  );
  const hubTabs = useSystemHubTabs({
    input,
    systemKey: system.id,
    requested: requestedTab,
  });
  const availableTabIds = useMemo(
    () => new Set(hubTabs.items.map((item) => item.id)),
    [hubTabs.items],
  );
  const hubActions = useSystemHubActions({ system, situation });
  const primary = pickPrimaryAction(hubActions.actions);

  const active = resolveActiveTab({
    requested: requestedTab,
    visibleIds: hubTabs.items.map((item) => item.id),
    settled: hubTabs.settled,
  });
  const tabHref = (tabId: string) =>
    tabId === SystemTabIds.overview
      ? resolveRoute(catalogRoutes.routes.systemDetail, { systemId: system.id })
      : resolveRoute(catalogRoutes.routes.systemTab, {
          systemId: system.id,
          tab: tabId,
        });
  const redirectTo = active.kind === "redirect" ? tabHref(active.tabId) : null;
  useEffect(() => {
    // A tab that is unknown or not for this caller: back to Overview without a history entry.
    if (redirectTo) void navigate(redirectTo, { replace: true });
  }, [redirectTo, navigate]);

  const tabContext = useMemo(
    (): SystemTabContext => ({
      system,
      situation,
      environmentId,
      canManageSystem,
      subPath: null,
    }),
    [system, situation, environmentId, canManageSystem],
  );

  const builtInMenu: BuiltInMenuItem[] = [];
  if (canManageSystem) {
    builtInMenu.push({
      id: "catalog.settings",
      label: isLocked ? "View settings" : "Edit system",
      group: "manage",
      onSelect: () => void navigate(tabHref(SystemTabIds.settings)),
    });
  }

  const activeTabId = active.kind === "show" ? active.tabId : undefined;

  return (
    <PageLayout
      title={system.name}
      status={status}
      meta={<MetaLine system={system} situation={situation} />}
      maxWidth="full"
      actions={
        <>
          {/* Server-backed state: a follow inherited from a group is
              explained in its menu. Hidden for guests. */}
          <FollowButton
            target={catalogSystemTarget}
            resourceKey={system.id}
            label={system.name}
            environments={followEnvironments}
          />
          <AskAssistantButton />
        </>
      }
      moreActions={
        <SystemActionsMenu
          systemName={system.name}
          actions={hubActions.actions}
          builtIn={builtInMenu}
          onSelectAction={hubActions.select}
        />
      }
    >
      {hubTabs.probes}
      {hubActions.probes}

      <RefreshFailedNotice read={systemRead} resource="this system" />
      {situationRead.state === "error" && (
        <QueryErrorState
          error={situationRead.error}
          resource="the system status"
          onRetry={() => void situationRead.refetch()}
        />
      )}
      {triageRead.state === "error" && (
        <QueryErrorState compact error={triageRead.error} resource="the open issues" hint="The status reflects health checks only." onRetry={() => void triageRead.refetch()} />
      )}

      <SituationCoverageWarning
        failedSources={situation?.coverage.failedSources ?? []}
        sourceLabels={situation?.coverage.sourceLabels}
        failedIssueSources={triageData?.failedSources}
        issueSourceLabels={triageData?.sourceLabels}
      />

      {banner && (
        <SystemOutageBanner
          systemId={system.id}
          banner={banner}
          acknowledgement={triageGroup?.acknowledgement}
          triageAvailable={triageRead.allowed}
          primary={primary}
          onSelectAction={hubActions.select}
          now={now}
        />
      )}

      {hubTabs.settled ? (
        <Tabs
          items={hubTabs.items}
          value={activeTabId ?? SystemTabIds.overview}
          onValueChange={(tabId) => void navigate(tabHref(tabId))}
        />
      ) : (
        <div className="flex gap-3 border-b border-border pb-2" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-6 w-24" />
          ))}
        </div>
      )}

      <div className="pt-2">
        {activeTabId === undefined && <Skeleton variant="card" />}
        {activeTabId === SystemTabIds.overview && (
          <SystemOverviewTab
            system={system}
            environmentId={environmentId}
            canManageSystem={canManageSystem}
            availableTabs={availableTabIds}
            status={status}
            rail={
              <SystemRail
                system={system}
                situationRead={situationRead}
                now={now}
              />
            }
          />
        )}
        {activeTabId === SystemTabIds.settings && (
          <SystemSettingsTab
            system={system}
            canManageSystem={canManageSystem}
            isGitOpsLocked={isLocked}
            lockBanner={provenance ?? undefined}
          />
        )}
        {activeTabId !== undefined &&
          activeTabId !== SystemTabIds.overview &&
          activeTabId !== SystemTabIds.settings && (
            <ContributedTab
              tabId={activeTabId}
              hubTabs={hubTabs}
              context={tabContext}
              actions={hubActions.actions}
              onSelectAction={hubActions.select}
            />
          )}
      </div>
    </PageLayout>
  );
};

/** The body of a contributed tab: its own component, then its sections. */
const ContributedTab: React.FC<{
  tabId: string;
  hubTabs: ReturnType<typeof useSystemHubTabs>;
  context: SystemTabContext;
  actions: readonly ReportedAction[];
  onSelectAction: (id: string) => void;
}> = ({ tabId, hubTabs, context, actions, onSelectAction }) => {
  const accessApi = useApi(accessApiRef);
  const [searchParams] = useSearchParams();
  const owner = hubTabs.tabExtensions.find(
    (extension) => extension.metadata?.id === tabId,
  );
  const sections = hubTabs.sectionExtensions
    .filter(
      (extension) =>
        extension.metadata?.tabId === tabId &&
        hubTabs.isSectionVisible(extension.id),
    )
    .toSorted((a, b) => (a.metadata?.order ?? 0) - (b.metadata?.order ?? 0));
  // `?kind=maintenance` (the old maintenance history URL) scrolls to and
  // focuses the matching section of the tab.
  const focusedSectionId = pickFocusedSection({
    kind: searchParams.get("kind"),
    sections: sections.map((section) => ({
      id: section.id,
      title:
        section.metadata?.title === undefined
          ? undefined
          : resolveText(section.metadata.title),
    })),
  });
  const focusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!focusedSectionId) return;
    const element = focusRef.current;
    if (!element) return;
    element.scrollIntoView?.({ block: "start" });
    element.focus({ preventScroll: true });
  }, [focusedSectionId]);

  const link = owner?.metadata?.globalLink?.({
    systemId: context.system.id,
    systemName: context.system.name,
  });
  // The link reuses its target route's gate (team-aware); an ungated link
  // is open to everyone who can see this page.
  const linkAccess = accessApi.useGateAccess(link?.gate ?? PUBLIC_GATE);
  // An empty tab says so, the same way for every tab. A link with an intent
  // (`?action=add`) gets the body, which opens the form it names.
  const emptyState = owner?.metadata?.emptyState;
  const tabIntent = tabIntentFromSearch({ searchParams });
  const emptiness = tabIntent ? undefined : hubTabs.emptinessOf(tabId);

  const ownerBody =
    owner && owner.metadata?.kind !== "container" ? (
      <ExtensionComponent extension={owner} context={context} />
    ) : null;
  return (
    <div className="space-y-6">
      {link && (
        // A caption for the tab's card: tucked against it (negative margin
        // cancels the stack gap), not floating alone between tabs and card.
        <p className="-mb-3 flex justify-end text-sm">
          {linkAccess.allowed ? (
            <Link to={link.href} className={cn(standaloneLinkClass, "inline-flex items-center gap-1")}>
              {resolveText(link.label)}
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : (
            <span className="text-muted-foreground">
              {resolveText(link.label)}
            </span>
          )}
        </p>
      )}
      {emptyState && emptiness ? (
        <SystemTabEmptyState
          emptyState={emptyState}
          emptiness={emptiness}
          action={findEmptyStateAction({ emptyState, actions })}
          onSelectAction={onSelectAction}
        />
      ) : (
        ownerBody
      )}
      {sections.map((section) => (
        <section
          key={section.id}
          ref={section.id === focusedSectionId ? focusRef : undefined}
          tabIndex={section.id === focusedSectionId ? -1 : undefined}
          aria-label={
            section.metadata?.title === undefined
              ? undefined
              : resolveText(section.metadata.title)
          }
          className="space-y-3 scroll-mt-4 focus:outline-none"
        >
          {section.metadata?.title && (
            <h2 className="text-base font-semibold text-foreground">
              {resolveText(section.metadata.title)}
            </h2>
          )}
          <ExtensionComponent extension={section} context={context} />
        </section>
      ))}
    </div>
  );
};

/**
 * The system hub (`/systems/:systemId/:tab?`): header with status and meta
 * line, the outage banner, one row of plugin tabs, and the tab body (the
 * Overview carries the right rail). Reads ONE system (`getSystem`), never
 * the whole catalog.
 */
export const SystemHubPage: React.FC = () => {
  const { systemId, tab } = useParams<{ systemId: string; tab?: string }>();
  const catalogClient = usePluginClient(CatalogApi);
  // Gate derived from `getSystem`'s contract (per-instance read on THIS
  // system, so a team grant on a team-private system counts): a caller who
  // may not read it gets the standard access-denied page instead of a page of
  // failed queries.
  const systemRead = catalogClient.getSystem.useGatedQuery(
    { systemId: systemId ?? "" },
    // The Settings tab holds what is being typed: a failed refresh keeps the page.
    { enabled: !!systemId, keepOnError: true },
  );
  const system = readyData(systemRead) ?? undefined;
  // Both route ids label their crumb with the system's name.
  useBreadcrumbLabel({
    routeId: catalogRoutes.routes.systemDetail.id,
    label: system?.name,
  });
  useBreadcrumbLabel({
    routeId: catalogRoutes.routes.systemTab.id,
    label: system?.name,
  });
  // Missing and hidden read the same: nobody learns that a system exists.
  if (systemRead.state === "idle" || isObjectMissing(systemRead)) {
    return (
      <NotFound
        subject="system"
        backTo={{ label: "systems", to: resolveRoute(catalogRoutes.routes.home) }}
      />
    );
  }
  if (systemRead.state === "error") {
    return (
      <PageLayout title="System">
        <QueryErrorState
          error={systemRead.error}
          resource="this system"
          onRetry={() => void systemRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (!system) {
    return (
      <PageLayout title="System" loading>
        {null}
      </PageLayout>
    );
  }
  return <SystemHub key={system.id} system={system} systemRead={systemRead} requestedTab={tab} />;
};
