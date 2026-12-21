import React, { useMemo } from "react";
import { Link, useParams, useNavigate, useSearchParams } from "react-router";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  useQueryClient,
  wrapInSuspense,
  ExtensionSlot,
  useMentionResolution,
  useBreadcrumbLabel,
  readyData,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { IncidentApi } from "../api";
import {
  incidentRoutes,
  incidentAccess,
  incidentResourceTypes,
  IncidentDetailsSlot,
  IncidentVisibilityEnum,
  incidentTarget,
} from "@checkstack/incident-common";
import {
  CatalogApi,
  catalogResourceTypes,
  catalogRoutes,
  catalogSystemTarget,
  SystemTabIds,
  readFromSystemParam,
  safeLinkHref,
} from "@checkstack/catalog-common";
import {
  Card,
  CardContent,
  Button,
  Badge,
  LoadingSpinner,
  BackLink,
  PageLayout,
  MarkdownBlock,
  preloadMarkdownHtml,
  ReferencedItems,
  LinksEditor,
  resolveSystemLabel,
  VisibilityBadge,
  QueryErrorState,
  formatDateTime,
} from "@checkstack/ui";
import {
  incidentDuration,
  incidentResolvedAt,
} from "./incidentDuration.logic";
import { MissingAccessNotice, TeamAccessEditor } from "@checkstack/auth-frontend";
import { FollowButton } from "@checkstack/notification-frontend";
import { followRef } from "@checkstack/notification-common";
import { INCIDENT_VISIBILITY_OPTIONS } from "../utils/visibilityOptions";
import {
  Calendar,
  CheckCircle2,
  Server,
  Edit2,
  ExternalLink,
  HeartPulse,
} from "lucide-react";
import { IncidentUpdatesSection } from "../components/IncidentUpdatesSection";
import { IncidentLinkedProblems } from "../components/IncidentLinkedProblems";
import {
  getIncidentStatusBadge,
  getIncidentSeverityBadge,
  getIncidentHealthOverrideBadge,
} from "../utils/badges";

// Updates and descriptions may embed HTML: fetch its parser while the page's
// data loads, so the first render is already final.
preloadMarkdownHtml();

const IncidentDetailPageContent: React.FC = () => {
  const { incidentId } = useParams<{ incidentId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const incidentClient = usePluginClient(IncidentApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const queryClient = useQueryClient();

  const incidentRead = incidentClient.getIncident.useGatedQuery(
    { id: incidentId ?? "" },
    { enabled: !!incidentId },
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
    void queryClient.invalidateQueries({ queryKey: [["healthcheck"]] });
  };

  const resolveMutation = incidentClient.resolveIncident.useMutation({
    toast: { ok: "Incident resolved", fail: "Failed to resolve" },
    onSuccess: () => {
      invalidateSystemHealth();
    },
  });

  // Hotlink mutations - self-persisting on this detail page (moved off the edit
  // dialog). Each refetches the incident so the links list reflects the change.
  const addLinkMutation = incidentClient.addLink.useMutation({
    toast: { fail: "Failed to add link" },
  });

  const updateLinkMutation = incidentClient.updateLink.useMutation({
    toast: { fail: "Failed to update link" },
  });

  const removeLinkMutation = incidentClient.removeLink.useMutation({
    toast: { fail: "Failed to remove link" },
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

  const getSystemName = (systemId: string): string => {
    return resolveSystemLabel({ systems, systemId });
  };

  if (loading) {
    return (
      <div className="p-12 flex justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  if (incidentRead.state === "error") {
    return (
      <div className="p-12">
        <QueryErrorState
          error={incidentRead.error}
          resource="the incident"
          onRetry={() => void incidentRead.refetch()}
        />
      </div>
    );
  }

  if (incidentRead.state === "denied") {
    return (
      <div className="p-12 text-center">
        <p className="text-muted-foreground">
          You do not have access to this incident.
        </p>
      </div>
    );
  }

  if (!incident) {
    return (
      <div className="p-12 text-center">
        <p className="text-muted-foreground">Incident not found</p>
        <BackLink
          onClick={() => navigate(resolveRoute(incidentRoutes.routes.overview, {}))}
          className="mt-4"
        >
          Back to Incidents
        </BackLink>
      </div>
    );
  }

  // `canManage` = may respond (operate): resolve, post updates, links.
  const canManage = canAccess(incident.id);
  // Editing the incident itself, deleting it and its team access need Manage.
  const canAdminister = canManageIncident(incident.id);
  const canResolve = canManage && incident.status !== "resolved";
  // A resolved incident's duration is fixed at its resolve time; it never
  // keeps growing from "now".
  const resolvedAt = incidentResolvedAt({
    status: incident.status,
    updatedAt: new Date(incident.updatedAt),
    updates: incident.updates.map((update) => ({
      statusChange: update.statusChange,
      createdAt: new Date(update.createdAt),
    })),
  });
  const duration = incidentDuration({
    createdAt: new Date(incident.createdAt),
    resolvedAt,
    now: new Date(),
  });
  // Use 'from' query param for back navigation, fallback to first affected system
  const sourceSystemId = readFromSystemParam({ params: searchParams }) ?? incident.systemIds[0];

  return (
    <PageLayout
      title={incident.title}
      subtitle="Incident details and status history"
      loading={false}
      allowed={true}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <FollowButton
            target={incidentTarget}
            resourceKey={incident.id}
            label={incident.title}
            parents={incident.systemIds.map((id) =>
              followRef(catalogSystemTarget, id),
            )}
          />
          {/* The incident's own fields (title, severity, systems, health
              override) are edited on the full-page editor. */}
          {canAdminister && (
            <Button variant="secondary" asChild>
              <Link
                to={resolveRoute(incidentRoutes.routes.edit, {
                  incidentId: incident.id,
                })}
              >
                <Edit2 className="mr-2 h-4 w-4" aria-hidden />
                Edit
              </Link>
            </Button>
          )}
          {sourceSystemId && (
            <BackLink
              onClick={() =>
                navigate(
                  resolveRoute(catalogRoutes.routes.systemTab, {
                    systemId: sourceSystemId,
                    tab: SystemTabIds.incidents,
                  }),
                )
              }
            >
              {`Back to ${getSystemName(sourceSystemId)}`}
            </BackLink>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {/* A viewer who cannot respond or edit gets the reason and who to ask,
            not a page with controls silently missing. */}
        {(!canManage || !canAdminister) && (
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
        )}
        {/* Incident summary panel: severity-led hero with a duration figure,
            status carried by the severity glyph and word, and a quiet
            metadata zone beneath. Static depth - this is a detail page. */}
        <div className="relative overflow-hidden rounded-lg border border-border/70 bg-card p-6">
          <div>
            <h3 className="mb-3 text-xs font-semibold text-muted-foreground">
              Incident details
            </h3>
            <div className="flex flex-wrap items-start justify-between gap-4">
              {/* Duration hero */}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {getIncidentSeverityBadge(incident.severity)}
                  {getIncidentStatusBadge(incident.status)}
                </div>
                <p className="mt-3 text-3xl font-bold leading-none tabular-nums text-foreground">
                  {duration.text}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {duration.ended ? "Resolved after" : "Duration so far"}
                </p>
              </div>
              {canResolve && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleResolve}
                  disabled={resolveMutation.isPending}
                >
                  <CheckCircle2 className="h-4 w-4 mr-1" />
                  Resolve
                </Button>
              )}
            </div>

            {/* "Who can change this" — filled by auth-frontend; renders nothing
                when the incident is not team-scoped. */}
            <ExtensionSlot slot={IncidentDetailsSlot} context={{ incident }} />

            {/* Quiet metadata zone */}
            <div className="mt-5 space-y-4 border-t border-border/60 pt-4">
              {incident.description && (
                <div>
                  <h4 className="text-xs font-medium text-muted-foreground mb-1">
                    Description
                  </h4>
                  <MarkdownBlock
                    size="sm"
                    className="text-foreground"
                    resolveMention={resolveMention}
                  >
                    {incident.description}
                  </MarkdownBlock>
                </div>
              )}

              {/* Derived from the authored text on every render - nothing is
                  stored twice, so an edit that drops a reference drops it here
                  too. */}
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
                    className="inline-flex items-center rounded-sm border border-border/70 bg-surface-inset px-2.5 py-0.5 text-xs font-medium text-foreground hover:border-primary/40"
                  >
                    {reference.label}
                  </Link>
                )}
              />

              <div className="border-t border-border/60 pt-4">
                <h4 className="text-xs font-medium text-muted-foreground mb-1">
                  Started
                </h4>
                <div className="flex items-center gap-2 text-sm text-foreground">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <span>{formatDateTime(incident.createdAt)}</span>
                </div>
              </div>

              {resolvedAt && (
                <div className="border-t border-border/60 pt-4">
                  <h4 className="text-xs font-medium text-muted-foreground mb-1">
                    Resolved
                  </h4>
                  <div className="flex items-center gap-2 text-sm text-foreground">
                    <CheckCircle2 className="h-4 w-4 text-status-up-text" />
                    <span>{formatDateTime(resolvedAt)}</span>
                  </div>
                </div>
              )}

              <div className="border-t border-border/60 pt-4">
                <h4 className="text-xs font-medium text-muted-foreground mb-2">
                  Affected systems
                </h4>
                <div className="flex flex-wrap gap-2">
                  {incident.systemIds.map((systemId) => (
                    <Badge key={systemId} variant="outline">
                      <Server className="h-3 w-3 mr-1" />
                      {getSystemName(systemId)}
                    </Badge>
                  ))}
                </div>
              </div>

              {incident.healthOverride &&
                incident.status !== "resolved" && (
                  <div className="border-t border-border/60 pt-4">
                    <h4 className="text-xs font-medium text-muted-foreground mb-2">
                      Health override
                    </h4>
                    <div className="flex flex-wrap items-center gap-2">
                      <HeartPulse className="h-4 w-4 text-muted-foreground" />
                      {getIncidentHealthOverrideBadge(incident.healthOverride)}
                      <span className="text-xs text-muted-foreground">
                        Forced onto the affected systems while this incident is
                        active.
                      </span>
                    </div>
                  </div>
                )}

              {/* Read-only links for viewers who cannot manage. Managers get
                  the self-persisting LinksEditor card below instead. */}
              {!canManage && incident.links.length > 0 && (
                <div className="border-t border-border/60 pt-4">
                  <h4 className="text-xs font-medium text-muted-foreground mb-2">
                    Links
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {incident.links.map((link) => (
                      <a
                        key={link.id}
                        href={safeLinkHref(link.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-primary hover:bg-muted"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>{link.label ?? link.url}</span>
                        <VisibilityBadge visibility={link.visibility} />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Status Updates - shared with the incident editor dialog. */}
        <Card>
          <CardContent className="p-6">
            <IncidentUpdatesSection
              incidentId={incident.id}
              currentStatus={incident.status}
              severity={incident.severity}
              updates={incident.updates}
              onChanged={handleUpdatesChanged}
              emptyDescription="No status updates have been posted for this incident."
            />
          </CardContent>
        </Card>

        {/* Problems behind the incident (internal; readers of the problems only). */}
        <IncidentLinkedProblems incidentId={incident.id} />

        {/* Links editor - self-persisting, managers only. Moved off the edit
            dialog so the living data lives on the detail page. */}
        {canManage && (
          <Card>
            <CardContent className="p-6">
              <LinksEditor
                title="Links"
                description="Attach Jira tickets, runbooks, dashboards, or any URL relevant to this incident."
                links={incident.links}
                visibility={{
                  options: INCIDENT_VISIBILITY_OPTIONS,
                  default: "public",
                  renderBadge: (v) => <VisibilityBadge visibility={v} />,
                }}
                busy={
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
            </CardContent>
          </Card>
        )}

        {/* Team access editor - self-persisting, managers only. Renders its own
            card (nothing when the incident is not team-scopable). */}
        {canAdminister && (
          <TeamAccessEditor
            resourceType="incident.incident"
            resourceId={incident.id}
            compact
            expanded
          />
        )}
      </div>
    </PageLayout>
  );
};

export const IncidentDetailPage = wrapInSuspense(IncidentDetailPageContent);
