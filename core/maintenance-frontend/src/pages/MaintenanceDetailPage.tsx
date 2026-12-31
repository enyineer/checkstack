import React, { useMemo } from "react";
import { Link, useParams } from "react-router";
import {
  isObjectMissing,
  usePluginClient,
  wrapInSuspense,
  accessApiRef,
  useApi,
  ExtensionSlot,
  useMentionResolution,
  useBreadcrumbLabel,
  readyData,
} from "@checkstack/frontend-api";
import { resolveRoute, doneText } from "@checkstack/common";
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
  CatalogApi,
} from "@checkstack/catalog-common";
import {
  NotFound,
  PageLayout,
  ActionIcon,
  Button,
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
  cn,
  touchTargetTiny,
} from "@checkstack/ui";
import { MissingAccessNotice, TeamAccessEditor } from "@checkstack/auth-frontend";
import { FollowButton } from "@checkstack/notification-frontend";
import { followRef } from "@checkstack/notification-common";
import { MAINTENANCE_VISIBILITY_OPTIONS } from "../utils/visibilityOptions";
import { CheckCircle2 } from "lucide-react";
import { MaintenanceUpdatesSection } from "../components/MaintenanceUpdatesSection";
import { deriveWindowHero } from "../components/maintenanceWindowHero.logic";
import { formatWindowRange } from "./maintenancesIndex.logic";
import {
  maintenancePageStatus,
} from "../utils/badges";

// Updates and descriptions may embed HTML: fetch its parser while the page's
// data loads, so the first render is already final.
preloadMarkdownHtml();

const MaintenanceDetailPageContent: React.FC = () => {
  const { maintenanceId } = useParams<{ maintenanceId: string }>();
  const now = useNow({ intervalMs: 30_000 });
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
    // An update may be half written: a failed refresh keeps the page.
    { enabled: !!maintenanceId, keepOnError: true },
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
    toast: { ok: doneText({ thing: "Maintenance", done: "completed" }), fail: "Could not complete" },
  });

  // Link mutations - self-persisting on this detail page (moved off the edit
  // dialog). Each refetches the maintenance so the links list reflects the
  // change.
  const addLinkMutation = maintenanceClient.addLink.useMutation({
    toast: { fail: "Could not add the link" },
  });

  const updateLinkMutation = maintenanceClient.updateLink.useMutation({
    toast: { fail: "Could not update the link" },
  });

  const removeLinkMutation = maintenanceClient.removeLink.useMutation({
    toast: { fail: "Could not remove the link" },
  });

  // Called by the shared updates section after an add / edit / delete.
  const handleUpdatesChanged = () => {
    void refetchMaintenance();
  };

  const handleComplete = () => {
    if (!maintenanceId) return;
    completeMutation.mutate({ id: maintenanceId });
  };

  // Missing and hidden read the same: nobody learns that a window exists.
  const notFound = (
    <NotFound
      subject="maintenance"
      backTo={{ label: "maintenance", to: resolveRoute(maintenanceRoutes.routes.overview) }}
    />
  );
  if (!maintenanceId || isObjectMissing(maintenanceRead)) return notFound;
  if (loading || maintenanceRead.state === "error") {
    return (
      <PageLayout title="Maintenance" loading={loading} loadingKind="detail">
        <QueryErrorState
          error={maintenanceRead.state === "error" ? maintenanceRead.error : undefined}
          resource="the maintenance"
          onRetry={() => void maintenanceRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (!maintenance) return notFound;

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
      status={maintenancePageStatus(maintenance.status)}
      meta={formatWindowRange({ startAt: maintenance.startAt, endAt: maintenance.endAt })}
      createAction={
        canComplete ? (
          <Button onClick={handleComplete} disabled={completeMutation.isPending}>
            <CheckCircle2 className="h-4 w-4" />
            Complete
          </Button>
        ) : undefined
      }
      actions={
        <>
          <FollowButton
            target={maintenanceTarget}
            resourceKey={maintenance.id}
            label={maintenance.title}
            parents={maintenance.systemIds.map((id) =>
              followRef(catalogSystemTarget, id),
            )}
          />
          {canAdminister && (
            <Button variant="secondary" asChild>
              <Link
                to={resolveRoute(maintenanceRoutes.routes.edit, {
                  maintenanceId: maintenance.id,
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
        <RefreshFailedNotice read={maintenanceRead} resource="this maintenance" />
        <EventDetailLayout
          notice={
            (!canManage || !canAdminister) && (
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
            )
          }
          figure={deriveWindowHero({
            startAt: maintenance.startAt,
            endAt: maintenance.endAt,
            status: maintenance.status,
            now,
          })}
          facts={[
            { label: "Start", value: <DateTimeText value={maintenance.startAt} mode="datetime" /> },
            { label: "End", value: <DateTimeText value={maintenance.endAt} mode="datetime" /> },
          ]}
          description={
            <>
              {maintenance.description && (
                <MarkdownBlock size="sm" className="text-foreground" resolveMention={resolveMention}>
                  {maintenance.description}
                </MarkdownBlock>
              )}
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
                    className={cn("inline-flex items-center rounded-sm border border-border/70 bg-surface-inset px-2.5 py-0.5 text-xs font-medium text-foreground hover:border-primary/40", touchTargetTiny)}
                  >
                    {reference.label}
                  </Link>
                )}
              />
            </>
          }
          updates={
            <MaintenanceUpdatesSection
              maintenanceId={maintenanceId}
              currentStatus={maintenance.status}
              updates={maintenance.updates}
              onChanged={handleUpdatesChanged}
              emptyDescription="No status updates have been posted for this maintenance."
            />
          }
          links={(canManage || maintenance.links.length > 0) && (
            <SectionCard title="Links">
              <div className="p-4">
                <LinksEditor
                  hideTitle
                  description="Attach change tickets, runbooks, dashboards, or any URL relevant to this maintenance."
                  canManage={canManage}
                  links={maintenance.links}
                  visibility={{
                    options: MAINTENANCE_VISIBILITY_OPTIONS,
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
              </div>
            </SectionCard>
          )}
          systems={maintenance.systemIds.map((systemId) => ({
            id: systemId,
            label: resolveSystemLabel({ systems, systemId }),
            to: resolveRoute(catalogRoutes.routes.systemDetail, { systemId }),
          }))}
          access={<ExtensionSlot slot={MaintenanceDetailsSlot} context={{ maintenance }} />}
        />
        {/* Team access editor - self-persisting, managers only. Renders its own
            card (nothing when the maintenance is not team-scopable). */}
        {canAdminister && (
          <TeamAccessEditor
            resourceType="maintenance.maintenance"
            resourceId={maintenanceId}
            compact
            expanded
            subject="this maintenance"
            inheritedFrom={{
              parentType: catalogResourceTypes.system,
              parentIds: maintenance.systemIds,
              kind: "operational",
            }}
          />
        )}
      </div>
    </PageLayout>
  );
};

export const MaintenanceDetailPage = wrapInSuspense(
  MaintenanceDetailPageContent,
);
