import React, { useMemo } from "react";
import { Link, useParams } from "react-router";
import {
  isObjectMissing,
  usePluginClient,
  accessApiRef,
  useApi,
  usePluginQueryInvalidation,
  wrapInSuspense,
  ExtensionSlot,
  useMentionResolution,
  useBreadcrumbLabel,
  readyData,
} from "@checkstack/frontend-api";
import { resolveRoute, doneText } from "@checkstack/common";
import { IncidentApi } from "../api";
import {
  incidentRoutes,
  incidentAccess,
  incidentResourceTypes,
  IncidentActionsSlot,
  IncidentDetailsSlot,
  IncidentVisibilityEnum,
  incidentTarget,
} from "@checkstack/incident-common";
import {
  CatalogApi,
  catalogResourceTypes,
  catalogRoutes,
  catalogSystemTarget,
} from "@checkstack/catalog-common";
import {
  ActionIcon,
  NotFound,
  Button,
  PageLayout,
  MarkdownBlock,
  preloadMarkdownHtml,
  ReferencedItems,
  LinksEditor,
  resolveSystemLabel,
  VisibilityBadge,
  QueryErrorState,
  RefreshFailedNotice,
  DateTimeText,
  EventDetailLayout,
  SectionCard,
  useNow,
  formatRelativeTime,
  cn,
  touchTargetTiny,
} from "@checkstack/ui";
import {
  incidentDuration,
  incidentResolvedAt,
} from "./incidentDuration.logic";
import { MissingAccessNotice, TeamAccessEditor } from "@checkstack/auth-frontend";
import { FollowButton } from "@checkstack/notification-frontend";
import { followRef } from "@checkstack/notification-common";
import { INCIDENT_VISIBILITY_OPTIONS } from "../utils/visibilityOptions";
import { CheckCircle2 } from "lucide-react";
import { IncidentUpdatesSection } from "../components/IncidentUpdatesSection";
import { IncidentLinkedProblems } from "../components/IncidentLinkedProblems";
import {
  getIncidentSeverityBadge,
  getIncidentHealthOverrideBadge,
  presentIncidentStatus,
} from "../utils/badges";

// Updates and descriptions may embed HTML: fetch its parser while the page's
// data loads, so the first render is already final.
preloadMarkdownHtml();

const IncidentDetailPageContent: React.FC = () => {
  const { incidentId } = useParams<{ incidentId: string }>();
  const now = useNow({ intervalMs: 30_000 });
  const incidentClient = usePluginClient(IncidentApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const refreshPlugin = usePluginQueryInvalidation();

  const incidentRead = incidentClient.getIncident.useGatedQuery(
    { id: incidentId ?? "" },
    // An update may be half written: a failed refresh keeps the page.
    { enabled: !!incidentId, keepOnError: true },
  );
  const incident = readyData(incidentRead) ?? undefined;
  const refetchIncident = incidentRead.refetch;
  useBreadcrumbLabel({
    routeId: incidentRoutes.routes.detail.id,
    label: incident?.title,
  });

  // Per-resource action gate: ORs the global rule with a team grant on THIS
  // incident. Empty ids until the incident loads; global managers get access
  // to everything automatically.
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: incidentAccess.incident.operate,
    objectType: incidentResourceTypes.incident,
    resourceIds: incident ? [incident.id] : [],
  });
  const { canAccess: canManageIncident } = accessApi.useResourceAccess({
    accessRule: incidentAccess.incident.manage,
    objectType: incidentResourceTypes.incident,
    resourceIds: incident ? [incident.id] : [],
  });

  // Only labels the affected systems (a failed or denied read falls back to
  // the raw id), never an empty state.
  // false-all-clear-safe: this read only turns system ids into names (a
  // failed or denied read falls back to the raw id); no empty state on the
  // page is computed from it.
  const systemsRead = catalogClient.listSystems.useGatedQuery({});
  const systems = readyData(systemsRead)?.systems ?? [];
  const loading =
    incidentRead.state === "loading" || systemsRead.state === "loading";

  // Every authored document on this page, so mention viewability is resolved
  // in ONE batched request before anything renders. Also feeds
  // `ReferencedItems`, so the chips and the inline links can never disagree
  // about which references are linkable.
  const mentionDocuments = useMemo(
    () => [
      incident?.description ?? "",
      ...(incident?.updates ?? []).map((update) => update.message),
    ],
    [incident],
  );
  // Links ONLY the references this viewer may actually open; anything
  // unreadable, deleted, or still being checked renders as plain text.
  const { resolveMention } = useMentionResolution({
    documents: mentionDocuments,
  });

  // Resolve mutation
  // Resolving (or a status change) lifts any health override this incident
  // forced, which is healthcheck's derived data - a DIFFERENT plugin - so its
  // queries need explicit invalidation (Pillar 2 of the query-invalidation rule).
  const invalidateSystemHealth = () => {
    void refreshPlugin({ pluginId: "healthcheck" });
  };

  const resolveMutation = incidentClient.resolveIncident.useMutation({
    toast: { ok: doneText({ thing: "Incident", done: "resolved" }), fail: "Could not resolve" },
    onSuccess: () => {
      invalidateSystemHealth();
    },
  });

  // Link mutations - self-persisting on this detail page (moved off the edit
  // dialog). Each refetches the incident so the links list reflects the change.
  const addLinkMutation = incidentClient.addLink.useMutation({
    toast: { fail: "Could not add the link" },
  });

  const updateLinkMutation = incidentClient.updateLink.useMutation({
    toast: { fail: "Could not update the link" },
  });

  const removeLinkMutation = incidentClient.removeLink.useMutation({
    toast: { fail: "Could not remove the link" },
  });

  // Called by the shared updates section after an add / edit / delete. A status
  // change can lift/apply a health override (healthcheck's derived data), so
  // refresh that too (Pillar 2 of the query-invalidation rule).
  const handleUpdatesChanged = () => {
    invalidateSystemHealth();
    void refetchIncident();
  };

  const handleResolve = () => {
    if (!incidentId) return;
    resolveMutation.mutate({ id: incidentId });
  };

  // Missing and hidden read the same: nobody learns that an incident exists.
  const notFound = (
    <NotFound
      subject="incident"
      backTo={{ label: "incidents", to: resolveRoute(incidentRoutes.routes.overview, {}) }}
    />
  );
  if (!incidentId || isObjectMissing(incidentRead)) return notFound;
  if (loading || incidentRead.state === "error") {
    return (
      <PageLayout title="Incident" loading={loading} loadingKind="detail">
        <QueryErrorState
          error={incidentRead.state === "error" ? incidentRead.error : undefined}
          resource="the incident"
          onRetry={() => void incidentRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (!incident) return notFound;

  // `canManage` = may respond (operate): resolve, post updates, links.
  const canManage = canAccess(incident.id);
  // Editing the incident itself, deleting it and its team access need Manage.
  const canAdminister = canManageIncident(incident.id);
  const canResolve = canManage && incident.status !== "resolved";
  // A resolved incident's duration is fixed at its resolve time; it never
  // keeps growing from "now".
  const resolvedAt = incidentResolvedAt({
    status: incident.status,
    resolvedAt: incident.resolvedAt ? new Date(incident.resolvedAt) : undefined,
    updatedAt: new Date(incident.updatedAt),
    updates: incident.updates.map((update) => ({
      statusChange: update.statusChange,
      createdAt: new Date(update.createdAt),
    })),
  });
  const duration = incidentDuration({
    createdAt: new Date(incident.createdAt),
    resolvedAt,
    now,
  });
  return (
    <PageLayout
      title={incident.title}
      // The word only: the severity keeps the one color (see `utils/badges`).
      status={{ kind: "neutral", label: presentIncidentStatus(incident.status).label }}
      meta={
        resolvedAt
          ? `Resolved ${formatRelativeTime(resolvedAt)}`
          : `Started ${formatRelativeTime(incident.createdAt)}`
      }
      createAction={
        canResolve ? (
          <Button onClick={handleResolve} disabled={resolveMutation.isPending}>
            <CheckCircle2 className="h-4 w-4" />
            Resolve
          </Button>
        ) : undefined
      }
      actions={
        <>
          <FollowButton
            target={incidentTarget}
            resourceKey={incident.id}
            label={incident.title}
            parents={incident.systemIds.map((id) =>
              followRef(catalogSystemTarget, id),
            )}
          />
          <ExtensionSlot slot={IncidentActionsSlot} context={{ incident }} />
          {/* The incident's own fields (title, severity, systems, health
              override) are edited on the full-page editor. */}
          {canAdminister && (
            <Button variant="secondary" asChild>
              <Link
                to={resolveRoute(incidentRoutes.routes.edit, {
                  incidentId: incident.id,
                })}
              >
                <ActionIcon kind="edit" className="mr-2 h-4 w-4" />
                Edit
              </Link>
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <RefreshFailedNotice read={incidentRead} resource="this incident" />
        <EventDetailLayout
          notice={
            (!canManage || !canAdminister) && (
              <MissingAccessNotice
                subject="this incident"
                action={canManage ? "edit" : "operate"}
                resourceType={incidentResourceTypes.incident}
                resourceId={incident.id}
                inheritedFrom={{
                  parentType: catalogResourceTypes.system,
                  parentIds: incident.systemIds,
                  kind: "operational",
                }}
              />
            )
          }
          figure={{
            label: duration.ended ? "Resolved after" : "Duration so far",
            value: duration.text,
          }}
          badge={getIncidentSeverityBadge(incident.severity)}
          facts={[
            { label: "Started", value: <DateTimeText value={incident.createdAt} mode="datetime" /> },
            resolvedAt && {
              label: "Resolved",
              value: <DateTimeText value={resolvedAt} mode="datetime" />,
            },
            incident.healthOverride &&
              incident.status !== "resolved" && {
                label: "Shown health of the affected systems",
                value: getIncidentHealthOverrideBadge(incident.healthOverride),
              },
          ]}
          description={
            <>
              {incident.description && (
                <MarkdownBlock size="sm" className="text-foreground" resolveMention={resolveMention}>
                  {incident.description}
                </MarkdownBlock>
              )}
              <ReferencedItems
                documents={mentionDocuments}
                resolve={(ref) => {
                  const url = resolveMention(ref);
                  // The label comes from the authored link text, so no lookup
                  // is needed - and an unresolvable reference is OMITTED rather
                  // than listed as a dead chip that still confirms it exists.
                  return url ? { ...ref, url } : undefined;
                }}
                renderLink={(reference) => (
                  <Link
                    to={reference.url}
                    className={cn("inline-flex items-center rounded-sm border border-border/70 bg-surface-inset px-2.5 py-0.5 text-xs font-medium text-foreground hover:border-primary/40", touchTargetTiny)}
                  >
                    {reference.label}
                  </Link>
                )}
              />
            </>
          }
          updates={
            <IncidentUpdatesSection
              incidentId={incident.id}
              currentStatus={incident.status}
              severity={incident.severity}
              updates={incident.updates}
              onChanged={handleUpdatesChanged}
              emptyDescription="No status updates have been posted for this incident."
            />
          }
          related={<IncidentLinkedProblems incidentId={incident.id} />}
          links={(canManage || incident.links.length > 0) && (
            <SectionCard title="Links">
              <div className="p-4">
                <LinksEditor
                  hideTitle
                  description="Attach Jira tickets, runbooks, dashboards, or any URL relevant to this incident."
                  canManage={canManage}
                  links={incident.links}
                  visibility={{
                    options: INCIDENT_VISIBILITY_OPTIONS,
                    default: "public",
                    renderBadge: (v) => <VisibilityBadge visibility={v} />,
                  }}
                  pending={
                    addLinkMutation.isPending ||
                    updateLinkMutation.isPending ||
                    removeLinkMutation.isPending
                  }
                  onAdd={async ({ label, url, visibility }) => {
                    await addLinkMutation.mutateAsync({
                      incidentId: incident.id,
                      label,
                      url,
                      visibility: IncidentVisibilityEnum.parse(
                        visibility ?? "public",
                      ),
                    });
                  }}
                  onEdit={async ({ id, label, url, visibility }) => {
                    await updateLinkMutation.mutateAsync({
                      id,
                      incidentId: incident.id,
                      label,
                      url,
                      visibility: visibility
                        ? IncidentVisibilityEnum.parse(visibility)
                        : undefined,
                    });
                  }}
                  onRemove={async (link) => {
                    await removeLinkMutation.mutateAsync({
                      id: link.id,
                      incidentId: incident.id,
                    });
                  }}
                />
              </div>
            </SectionCard>
          )}
          systems={incident.systemIds.map((systemId) => ({
            id: systemId,
            label: resolveSystemLabel({ systems, systemId }),
            to: resolveRoute(catalogRoutes.routes.systemDetail, { systemId }),
          }))}
          access={<ExtensionSlot slot={IncidentDetailsSlot} context={{ incident }} />}
        />
        {/* Team access editor - self-persisting, managers only. Renders its own
            card (nothing when the incident is not team-scopable). */}
        {canAdminister && (
          <TeamAccessEditor
            resourceType="incident.incident"
            resourceId={incident.id}
            compact
            expanded
            subject="this incident"
            inheritedFrom={{
              parentType: catalogResourceTypes.system,
              parentIds: incident.systemIds,
              kind: "operational",
            }}
          />
        )}
      </div>
    </PageLayout>
  );
};

export const IncidentDetailPage = wrapInSuspense(IncidentDetailPageContent);
