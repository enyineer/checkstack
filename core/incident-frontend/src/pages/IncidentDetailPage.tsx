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
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { IncidentApi } from "../api";
import {
  incidentRoutes,
  incidentAccess,
  incidentResourceTypes,
  IncidentDetailsSlot,
  IncidentVisibilityEnum,
} from "@checkstack/incident-common";
import {
  CatalogApi,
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
  useToast,
  PageLayout,
  toastError,
  cn,
  MarkdownBlock,
  ReferencedItems,
  LinksEditor,
} from "@checkstack/ui";
import { TeamAccessEditor } from "@checkstack/auth-frontend";
import { INCIDENT_VISIBILITY_OPTIONS } from "../utils/visibilityOptions";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Server,
  ExternalLink,
  HeartPulse,
} from "lucide-react";
import { VisibilityBadge } from "../utils/visibilityBadge";
import { format, formatDistanceToNow } from "date-fns";
import { IncidentUpdatesSection } from "../components/IncidentUpdatesSection";
import {
  getIncidentStatusBadge,
  getIncidentSeverityBadge,
  getIncidentHealthOverrideBadge,
  getIncidentSeverityAccentClass,
} from "../utils/badges";

const IncidentDetailPageContent: React.FC = () => {
  const { incidentId } = useParams<{ incidentId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const incidentClient = usePluginClient(IncidentApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const queryClient = useQueryClient();
  const toast = useToast();

  // Fetch incident with useQuery
  const {
    data: incident,
    isLoading: incidentLoading,
    refetch: refetchIncident,
  } = incidentClient.getIncident.useQuery(
    { id: incidentId ?? "" },
    { enabled: !!incidentId },
  );
  useBreadcrumbLabel({
    routeId: incidentRoutes.routes.detail.id,
    label: incident?.title,
  });

  // Per-resource action gate: ORs the global rule with a team grant on THIS
  // incident. Empty ids until the incident loads; global managers get access
  // to everything automatically.
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: incidentAccess.incident.manage,
    objectType: incidentResourceTypes.incident,
    resourceIds: incident ? [incident.id] : [],
  });

  // Fetch systems with useQuery
  const { data: systemsData, isLoading: systemsLoading } =
    catalogClient.getSystems.useQuery({});

  const systems = systemsData?.systems ?? [];
  const loading = incidentLoading || systemsLoading;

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
    onSuccess: () => {
      invalidateSystemHealth();
      toast.success("Incident resolved");
      void refetchIncident();
    },
    onError: (error) => {
      toastError(toast, "Failed to resolve", error);
    },
  });

  // Hotlink mutations - self-persisting on this detail page (moved off the edit
  // dialog). Each refetches the incident so the links list reflects the change.
  const addLinkMutation = incidentClient.addLink.useMutation({
    onSuccess: () => {
      void refetchIncident();
    },
    onError: (error) => {
      toastError(toast, "Failed to add link", error);
    },
  });

  const updateLinkMutation = incidentClient.updateLink.useMutation({
    onSuccess: () => {
      void refetchIncident();
    },
    onError: (error) => {
      toastError(toast, "Failed to update link", error);
    },
  });

  const removeLinkMutation = incidentClient.removeLink.useMutation({
    onSuccess: () => {
      void refetchIncident();
    },
    onError: (error) => {
      toastError(toast, "Failed to remove link", error);
    },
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
    return systems.find((s) => s.id === systemId)?.name ?? systemId;
  };

  if (loading) {
    return (
      <div className="p-12 flex justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  if (!incident) {
    return (
      <div className="p-12 text-center">
        <p className="text-muted-foreground">Incident not found</p>
        <BackLink
          onClick={() => navigate(resolveRoute(incidentRoutes.routes.config, {}))}
          className="mt-4"
        >
          Back to Incidents
        </BackLink>
      </div>
    );
  }

  const canManage = canAccess(incident.id);
  const canResolve = canManage && incident.status !== "resolved";
  // Use 'from' query param for back navigation, fallback to first affected system
  const sourceSystemId = readFromSystemParam({ params: searchParams }) ?? incident.systemIds[0];

  return (
    <PageLayout
      title={incident.title}
      subtitle="Incident details and status history"
      icon={AlertTriangle}
      loading={false}
      allowed={true}
      actions={
        sourceSystemId ? (
          <BackLink
            onClick={() =>
              navigate(
                resolveRoute(incidentRoutes.routes.systemHistory, {
                  systemId: sourceSystemId,
                }),
              )
            }
          >
            Back to History
          </BackLink>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {/* Incident summary panel: severity-led hero with a duration figure,
            multi-encoded status (hue + pill + left accent stripe), and a quiet
            metadata zone beneath. Static depth - this is a detail page. */}
        <div className="relative overflow-hidden rounded-[var(--d-card-r)] border border-border/70 bg-gradient-to-b from-surface-2 to-surface p-[var(--d-pad)] shadow-[0_1px_2px_hsl(var(--foreground)/0.04),0_10px_30px_-14px_hsl(var(--foreground)/0.12)]">
          {/* Severity accent stripe: signal by hue + position, not color alone. */}
          <span
            className={cn(
              "absolute inset-y-0 left-0 w-1",
              getIncidentSeverityAccentClass(incident.severity),
            )}
            aria-hidden
          />

          <div className="pl-2">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Incident Details
            </h3>
            <div className="flex flex-wrap items-start justify-between gap-4">
              {/* Duration hero */}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {getIncidentSeverityBadge(incident.severity)}
                  {getIncidentStatusBadge(incident.status)}
                </div>
                <p className="mt-3 text-3xl font-bold leading-none tabular-nums text-foreground">
                  {formatDistanceToNow(new Date(incident.createdAt), {
                    addSuffix: false,
                  })}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Duration</p>
              </div>
              {canResolve && (
                <Button
                  variant="outline"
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
                    className="inline-flex items-center rounded-full border border-border/70 bg-surface-inset px-2.5 py-0.5 text-xs font-medium text-foreground hover:border-primary/40"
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
                  <span>{format(new Date(incident.createdAt), "PPpp")}</span>
                </div>
              </div>

              <div className="border-t border-border/60 pt-4">
                <h4 className="text-xs font-medium text-muted-foreground mb-2">
                  Affected Systems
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

              {/* Read-only hotlinks for viewers who cannot manage. Managers get
                  the self-persisting LinksEditor card below instead. */}
              {!canManage && incident.links.length > 0 && (
                <div className="border-t border-border/60 pt-4">
                  <h4 className="text-xs font-medium text-muted-foreground mb-2">
                    Hotlinks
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

        {/* Hotlinks editor - self-persisting, managers only. Moved off the edit
            dialog so the living data lives on the detail page. */}
        {canManage && (
          <Card>
            <CardContent className="p-6">
              <LinksEditor
                title="Hotlinks"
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
        {canManage && (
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
