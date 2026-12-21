import React, { useMemo } from "react";
import {
  useParams,
  Link,
  useNavigate,
  useSearchParams,
} from "react-router";
import {
  usePluginClient,
  wrapInSuspense,
  accessApiRef,
  useApi,
  ExtensionSlot,
  useMentionResolution,
  useBreadcrumbLabel,
  readyData,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { MaintenanceApi } from "../api";
import {
  maintenanceRoutes,
  maintenanceAccess,
  maintenanceResourceTypes,
  MaintenanceDetailsSlot,
  MaintenanceVisibilityEnum,
  maintenanceTarget,
} from "@checkstack/maintenance-common";
import {
  catalogResourceTypes,
  catalogRoutes,
  catalogSystemTarget,
  SystemTabIds,
  CatalogApi,
  safeLinkHref,
  readFromSystemParam,
} from "@checkstack/catalog-common";
import {
  Card,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  CardContent,
  Badge,
  LoadingSpinner,
  EmptyState,
  PageLayout,
  BackLink,
  Button,
  MarkdownBlock,
  preloadMarkdownHtml,
  ReferencedItems,
  LinksEditor,
  resolveSystemLabel,
  VisibilityBadge,
  QueryErrorState,
  formatDateTime,
} from "@checkstack/ui";
import { MissingAccessNotice, TeamAccessEditor } from "@checkstack/auth-frontend";
import { FollowButton } from "@checkstack/notification-frontend";
import { followRef } from "@checkstack/notification-common";
import { MAINTENANCE_VISIBILITY_OPTIONS } from "../utils/visibilityOptions";
import {
  Calendar,
  Clock,
  Wrench,
  Server,
  CheckCircle2,
  ExternalLink,
  Pencil,
} from "lucide-react";
import { MaintenanceUpdatesSection } from "../components/MaintenanceUpdatesSection";
import { MaintenanceWindowHero } from "../components/MaintenanceWindowHero";
import {
  getMaintenanceStatusBadge,
} from "../utils/badges";

// Updates and descriptions may embed HTML: fetch its parser while the page's
// data loads, so the first render is already final.
preloadMarkdownHtml();

const MaintenanceDetailPageContent: React.FC = () => {
  const { maintenanceId } = useParams<{ maintenanceId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const maintenanceClient = usePluginClient(MaintenanceApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);

  // Per-resource gate: ORs the global rule with a team grant on THIS
  // maintenance (global-manage users pass automatically). Gates the
  // "Complete" and "Add update" actions.
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: maintenanceAccess.maintenance.operate,
    objectType: maintenanceResourceTypes.maintenance,
    resourceIds: [maintenanceId ?? ""],
  });
  const { canAccess: canManageMaintenance } = accessApi.useResourceAccess({
    accessRule: maintenanceAccess.maintenance.manage,
    objectType: maintenanceResourceTypes.maintenance,
    resourceIds: [maintenanceId ?? ""],
  });

  const maintenanceRead = maintenanceClient.getMaintenance.useGatedQuery(
    { id: maintenanceId ?? "" },
    { enabled: !!maintenanceId },
  );
  const maintenance = readyData(maintenanceRead) ?? undefined;
  const refetchMaintenance = maintenanceRead.refetch;
  useBreadcrumbLabel({
    routeId: maintenanceRoutes.routes.detail.id,
    label: maintenance?.title,
  });

  // Only labels the affected systems (a failed or denied read falls back to
  // the raw id), never an empty state.
  // false-all-clear-safe: this read only turns system ids into names (a
  // failed or denied read falls back to the raw id); no empty state on the
  // page is computed from it.
  const systemsRead = catalogClient.listSystems.useGatedQuery({});
  const systems = readyData(systemsRead)?.systems ?? [];
  const loading =
    maintenanceRead.state === "loading" || systemsRead.state === "loading";

  // Every authored document on this page, so mention viewability is resolved
  // in ONE batched request before anything renders. Also feeds
  // `ReferencedItems`, so the chips and the inline links can never disagree.
  const mentionDocuments = useMemo(
    () => [
      maintenance?.description ?? "",
      ...(maintenance?.updates ?? []).map((update) => update.message),
    ],
    [maintenance],
  );
  // Links ONLY the references this viewer may actually open.
  const { resolveMention } = useMentionResolution({
    documents: mentionDocuments,
  });

  // Complete mutation
  const completeMutation = maintenanceClient.closeMaintenance.useMutation({
    toast: { ok: "Maintenance completed", fail: "Failed to complete" },
  });

  // Hotlink mutations - self-persisting on this detail page (moved off the edit
  // dialog). Each refetches the maintenance so the links list reflects the
  // change.
  const addLinkMutation = maintenanceClient.addLink.useMutation({
    toast: { fail: "Failed to add link" },
  });

  const updateLinkMutation = maintenanceClient.updateLink.useMutation({
    toast: { fail: "Failed to update link" },
  });

  const removeLinkMutation = maintenanceClient.removeLink.useMutation({
    toast: { fail: "Failed to remove link" },
  });

  // Called by the shared updates section after an add / edit / delete.
  const handleUpdatesChanged = () => {
    void refetchMaintenance();
  };

  const handleComplete = () => {
    if (!maintenanceId) return;
    completeMutation.mutate({ id: maintenanceId });
  };

  const getSystemName = (systemId: string): string => {
    return resolveSystemLabel({ systems, systemId });
  };

  if (!maintenanceId) {
    return (
      <EmptyState
        title="Maintenance not found"
        description="No maintenance ID was provided."
      />
    );
  }

  if (loading) {
    return (
      <div className="p-12 flex justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  if (maintenanceRead.state === "error") {
    return (
      <div className="p-12">
        <QueryErrorState
          error={maintenanceRead.error}
          resource="the maintenance"
          onRetry={() => void maintenanceRead.refetch()}
        />
      </div>
    );
  }

  if (maintenanceRead.state === "denied") {
    return (
      <div className="p-12 text-center">
        <p className="text-muted-foreground">
          You do not have access to this maintenance.
        </p>
      </div>
    );
  }

  if (!maintenance) {
    return (
      <EmptyState
        title="Maintenance not found"
        description="The requested maintenance could not be found."
      />
    );
  }

  // Use 'from' query param for back navigation, fallback to first affected system
  const sourceSystemId = readFromSystemParam({ params: searchParams }) ??
    maintenance.systemIds[0];
  // `canManage` = may respond (operate): complete, post updates, links.
  const canManage = canAccess(maintenanceId);
  // The team access editor needs Manage.
  const canAdminister = canManageMaintenance(maintenanceId);
  const canComplete =
    canManage &&
    maintenance.status !== "completed" &&
    maintenance.status !== "cancelled";

  return (
    <PageLayout
      title={maintenance.title}
      subtitle="Maintenance details and status history"
      loading={false}
      allowed={true}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <FollowButton
            target={maintenanceTarget}
            resourceKey={maintenance.id}
            label={maintenance.title}
            parents={maintenance.systemIds.map((id) =>
              followRef(catalogSystemTarget, id),
            )}
          />
          {canAdminister && (
            <Button
              variant="secondary"
              onClick={() =>
                void navigate(
                  resolveRoute(maintenanceRoutes.routes.edit, {
                    maintenanceId: maintenance.id,
                  }),
                )
              }
            >
              <Pencil className="mr-2 h-4 w-4" />
              Edit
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
            subject="this maintenance"
            action={canManage ? "edit" : "operate"}
            resourceType={maintenanceResourceTypes.maintenance}
            resourceId={maintenance.id}
            inheritedFrom={{
              parentType: catalogResourceTypes.system,
              parentIds: maintenance.systemIds,
              kind: "operational",
            }}
          />
        )}
        {/* Maintenance Info Card */}
        <Card className="relative overflow-hidden border-border/70 bg-card">
          <CardHeader className="border-b border-border">
            <CardHeaderRow>
              <div className="flex items-center gap-2">
                <Wrench className="h-5 w-5 text-muted-foreground" />
                <CardTitle>Maintenance details</CardTitle>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {getMaintenanceStatusBadge(maintenance.status)}
                {canComplete && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleComplete}
                    disabled={completeMutation.isPending}
                  >
                    <CheckCircle2 className="h-4 w-4 mr-1" />
                    Complete
                  </Button>
                )}
              </div>
            </CardHeaderRow>
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            {/* Single number-led hero: the window length, or a live remaining
                countdown while in progress. Derived purely from start/end. */}
            <MaintenanceWindowHero
              startAt={maintenance.startAt}
              endAt={maintenance.endAt}
              status={maintenance.status}
            />
            {/* "Who can change this" — filled by auth-frontend; renders nothing
                when the maintenance is not team-scoped. */}
            <ExtensionSlot
              slot={MaintenanceDetailsSlot}
              context={{ maintenance }}
            />
            {maintenance.description && (
              <div>
                <h4 className="text-xs font-medium text-muted-foreground mb-1">
                  Description
                </h4>
                <MarkdownBlock
                  size="sm"
                  className="text-foreground"
                  resolveMention={resolveMention}
                >
                  {maintenance.description}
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
                // The label comes from the authored link text, so no lookup is
                // needed - and an unresolvable reference is OMITTED rather than
                // listed as a dead chip that still confirms it exists.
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

            <div className="grid grid-cols-2 gap-4">
              {/* Label above the value, like the incident page. */}
              <div>
                <h4 className="mb-1 text-xs font-medium text-muted-foreground">
                  Start time
                </h4>
                <div className="flex items-center gap-2 text-sm text-foreground">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <span>{formatDateTime(maintenance.startAt)}</span>
                </div>
              </div>
              <div>
                <h4 className="mb-1 text-xs font-medium text-muted-foreground">
                  End time
                </h4>
                <div className="flex items-center gap-2 text-sm text-foreground">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  <span>{formatDateTime(maintenance.endAt)}</span>
                </div>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-medium text-muted-foreground mb-2">
                Affected systems
              </h4>
              <div className="flex flex-wrap gap-2">
                {maintenance.systemIds.map((systemId) => (
                  <Link
                    key={systemId}
                    to={resolveRoute(catalogRoutes.routes.systemDetail, {
                      systemId,
                    })}
                  >
                    <Badge
                      variant="outline"
                      className="cursor-pointer hover:bg-muted"
                    >
                      <Server className="h-3 w-3 mr-1" />
                      {getSystemName(systemId)}
                    </Badge>
                  </Link>
                ))}
              </div>
            </div>

            {/* Read-only links for viewers who cannot manage. Managers get
                the self-persisting LinksEditor card below instead. */}
            {!canManage && maintenance.links.length > 0 && (
              <div>
                <h4 className="text-xs font-medium text-muted-foreground mb-2">
                  Links
                </h4>
                <div className="flex flex-wrap gap-2">
                  {maintenance.links.map((link) => (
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
          </CardContent>
        </Card>

        {/* Status updates (the shared updates section). */}
        <Card>
          <CardContent className="p-6">
            <MaintenanceUpdatesSection
              maintenanceId={maintenanceId}
              currentStatus={maintenance.status}
              updates={maintenance.updates}
              onChanged={handleUpdatesChanged}
              emptyDescription="No status updates have been posted for this maintenance."
            />
          </CardContent>
        </Card>

        {/* Links editor - self-persisting, managers only. Moved off the edit
            dialog so the living data lives on the detail page. */}
        {canManage && (
          <Card>
            <CardContent className="p-6">
              <LinksEditor
                title="Links"
                description="Attach change tickets, runbooks, dashboards, or any URL relevant to this maintenance."
                links={maintenance.links}
                visibility={{
                  options: MAINTENANCE_VISIBILITY_OPTIONS,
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
                    maintenanceId,
                    label,
                    url,
                    visibility: MaintenanceVisibilityEnum.parse(
                      visibility ?? "public",
                    ),
                  });
                }}
                onEdit={async ({ id, label, url, visibility }) => {
                  await updateLinkMutation.mutateAsync({
                    id,
                    maintenanceId,
                    label,
                    url,
                    visibility: visibility
                      ? MaintenanceVisibilityEnum.parse(visibility)
                      : undefined,
                  });
                }}
                onRemove={async (link) => {
                  await removeLinkMutation.mutateAsync({
                    id: link.id,
                    maintenanceId,
                  });
                }}
              />
            </CardContent>
          </Card>
        )}

        {/* Team access editor - self-persisting, managers only. Renders its own
            card (nothing when the maintenance is not team-scopable). */}
        {canAdminister && (
          <TeamAccessEditor
            resourceType="maintenance.maintenance"
            resourceId={maintenanceId}
            compact
            expanded
          />
        )}
      </div>
    </PageLayout>
  );
};

export const MaintenanceDetailPage = wrapInSuspense(
  MaintenanceDetailPageContent,
);
