import { GIT_MANAGED_REASON, useProvenanceLocks } from "@checkstack/gitops-frontend";
import React, { useEffect, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { SloApi } from "../api";
import { FollowButton } from "@checkstack/notification-frontend";
import {
  SLO_DIGEST_RESOURCE,
  sloAccess,
  sloDigestTarget,
  sloResourceTypes,
  sloRoutes,
  pluginMetadata as sloPluginMetadata,
  type SloObjective,
} from "@checkstack/slo-common";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import {
  APP_DOC_SLUGS,
  docsPath,
  readSystemFilter,
  systemFilterHref,
  withoutSystemFilter,
  resolveRoute,
  doneText,
} from "@checkstack/common";
import { TipBanner } from "@checkstack/tips-frontend";
import {
  Button,
  useConfirm,
  DataTable,
  EmptyState,
  PageLayout,
  SloScale,
  type ListColumns,
  HIDDEN_SYSTEM_LABEL,
  resolveSystemLabel,
  QueryBoundary,
  linkClass, standaloneLinkClass,
  NoValue,
} from "@checkstack/ui";
import { ExternalLink, Plus, Target } from "lucide-react";
import { MilestoneFeed } from "../components/MilestoneFeed";
import {
  describeMeasures,
  sloIdentity,
} from "../components/sloDisplay.logic";
import { useCheckNames } from "../useCheckNames";
import {
  compareSloRows,
  sloRowView,
  type SloRowView,
} from "./sloIndex.logic";

const DOCS_SLO = docsPath({ slug: APP_DOC_SLUGS.slo });

interface SloRow {
  objective: SloObjective;
  view: SloRowView;
  /** How fast the allowed downtime is used, for sorting; null = no data. */
  burnRate: number | null;
  systemName: string;
  /** What the SLO measures: a check name or "Overall availability". */
  measures: string;
  /** Readable identity used in dialogs and labels. */
  identity: string;
}

/**
 * Monitors > SLOs. One table for everyone: status, system, objective, the
 * downtime left and how fast it is used. Create, edit and delete render only
 * for callers the contract authorizes (create via `createObjective`'s gate,
 * edit/delete per row via the objective's manage grant). `?system=<id>`
 * narrows to one system. New and Edit open the full-page editor
 * (`/slos/new`, `/slos/:sloId/edit`); the old `?action=create` link
 * (bookmarks, `/slos/config` redirects) forwards to `/slos/new`.
 */
const SlosPageContent: React.FC = () => {
  const sloClient = usePluginClient(SloApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const [searchParams, setSearchParams] = useSearchParams();
  const systemFilter = readSystemFilter({ searchParams });

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    SloApi.contract.createObjective,
  );
  // The weekly digest names every objective, so only global SLO readers may
  // follow it (the backend enforces the same rule).
  const { allowed: canFollowDigest } = accessApi.useGateAccess({
    anyRule: [sloAccess.slo.read, sloAccess.slo.manage],
  });

  const objectivesQuery = sloClient.listObjectives.useGatedQuery({});
  // Rows are rendered only inside the QueryBoundary's ready branch; outside it
  // the list only feeds the per-row access check (neutral when not ready).
  const objectivesData = readyData(objectivesQuery);
  const objectives = useMemo(
    () => objectivesData?.objectives ?? [],
    [objectivesData],
  );
  // System names only label rows: without them a row shows the hidden-system
  // label, so a failed or denied systems read never empties the table.
  const systemsData = readyData(catalogClient.listSystems.useGatedQuery({}));
  const systems = useMemo(() => systemsData?.systems ?? [], [systemsData]);
  const checkNames = useCheckNames();

  const { canAccess } = accessApi.useResourceAccess({
    accessRule: sloAccess.slo.manage,
    objectType: sloResourceTypes.slo,
    resourceIds: objectives.map((item) => item.objective.id),
  });

  const rows = useMemo<SloRow[]>(() => {
    const names = new Map(systems.map((system) => [system.id, system.name]));
    return objectives
      .filter(
        (item) =>
          systemFilter === undefined ||
          item.objective.systemId === systemFilter,
      )
      .map((item) => {
        const systemName =
          names.get(item.objective.systemId) ?? HIDDEN_SYSTEM_LABEL;
        const measures = describeMeasures({
          healthCheckConfigurationId: item.objective.healthCheckConfigurationId,
          checkName: checkNames.get(
            item.objective.healthCheckConfigurationId ?? "",
          ),
        });
        return {
          objective: item.objective,
          view: sloRowView({ status: item.status }),
          burnRate: item.status.burnRate,
          systemName,
          measures,
          identity: sloIdentity({
            systemName,
            measures,
            target: item.objective.target,
            windowDays: item.objective.windowDays,
          }),
        };
      })
      .toSorted((a, b) => compareSloRows({ a, b }));
  }, [objectives, systems, systemFilter, checkNames]);

  const { getLock } = useProvenanceLocks();
  const confirm = useConfirm();
  const navigate = useNavigate();

  /** The new-SLO editor, with the page's system filter preselected. */
  const createHref = systemFilter
    ? systemFilterHref({ route: sloRoutes.routes.create, systemId: systemFilter })
    : resolveRoute(sloRoutes.routes.create);

  // ?action=create (old /slos/config links and bookmarks): the editor is a
  // page now, so forward there.
  const wantsCreate = searchParams.get("action") === "create";
  useEffect(() => {
    if (wantsCreate) void navigate(createHref, { replace: true });
  }, [wantsCreate, createHref, navigate]);

  const deleteMutation = sloClient.deleteObjective.useMutation({
    toast: { ok: doneText({ thing: "SLO", done: "deleted" }), fail: "Could not delete the SLO" },
  });
  const requestDelete = async ({ id, identity }: { id: string; identity: string }) => {
    const confirmed = await confirm.confirmDelete({
      type: "SLO",
      name: `the SLO for ${identity}`,
      loses: "Its history is deleted too.",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const openCreate = () => void navigate(createHref);

  const columns: ListColumns<SloRow> = {
    name: {
      id: "objective",
      text: (row) => row.identity,
      to: (row) =>
        resolveRoute(sloRoutes.routes.detail, { sloId: row.objective.id }),
    },
    status: {
      sortValue: (row) => row.view.word,
      value: (row) => ({ status: row.view.kind, word: row.view.word }),
    },
    facts: [
      {
        id: "system",
        header: "System",
        priority: "low",
        card: false,
        width: "10rem",
        sortValue: (row) => row.systemName,
        searchValue: (row) => row.systemName,
        cell: (row) => (
          <Link
            to={resolveRoute(catalogRoutes.routes.systemDetail, {
              systemId: row.objective.systemId,
            })}
            className={standaloneLinkClass}
          >
            {row.systemName}
          </Link>
        ),
      },
      {
        id: "budget",
        header: "Downtime left",
        priority: "high",
        card: true,
        width: "14rem",
        sortValue: (row) => row.view.remainingPercent ?? -1,
        cell: (row) => (
          <div className="flex min-w-40 items-center gap-3">
            <SloScale
              remainingPercent={row.view.remainingPercent}
              status={row.view.kind}
              className="flex-1"
            />
            <span className="w-14 shrink-0 text-right text-xs numeric">
              {row.view.leftText ?? <NoValue />}
            </span>
          </div>
        ),
      },
      {
        id: "burn",
        header: "Pace",
        priority: "medium",
        card: true,
        width: "9rem",
        sortValue: (row) => row.burnRate ?? -1,
        cell: (row) => (
          <span
            className="text-sm"
            title="How fast the allowed downtime is being used. Within pace, it lasts for the whole period."
          >
            {row.view.paceText ?? <NoValue />}
          </span>
        ),
      },
    ],
    actions: (row) => {
      const disabledReason = getLock({ kind: "SLO", entityId: row.objective.id }).isLocked
        ? GIT_MANAGED_REASON
        : undefined;
      return canAccess(row.objective.id)
        ? {
            primary: {
              kind: "edit",
              disabledReason,
              to: resolveRoute(sloRoutes.routes.edit, {
                sloId: row.objective.id,
              }),
            },
            more: [
              {
                kind: "delete",
                disabledReason,
                onClick: () =>
                  void requestDelete({
                    id: row.objective.id,
                    identity: row.identity,
                  }),
              },
            ],
          }
        : undefined;
    },
  };

  return (
    <PageLayout
      title="SLOs"
      subtitle="How often your systems must be up, and how much downtime each target still allows."
      actions={
        canFollowDigest ? (
          <FollowButton
            target={sloDigestTarget}
            resourceKey={SLO_DIGEST_RESOURCE.key}
            label="SLO digest"
          />
        ) : undefined
      }
      // Hidden while the empty list's own "New SLO" is on screen.
      createAction={
        canCreate ? (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            New SLO
          </Button>
        ) : undefined
      }
    >
      {/* The empty state already explains what an SLO is. */}
      {rows.length > 0 && (
        <TipBanner
          plugin={sloPluginMetadata}
          id="config.intro"
          gate={{ open: "Explains the concept; suggests no action." }}
          title="What an SLO does"
          description={
            <>
              An SLO is a reliability target for a system, for example up
              99.9% of the time over 30 days. Checkstack measures it from your
              health check history and shows how much downtime is left.{" "}
              <a
                href={DOCS_SLO}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-0.5 ${linkClass}`}
              >
                Learn more
                <ExternalLink className="h-3 w-3" />
              </a>
            </>
          }
        />
      )}
      {systemFilter && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">System</span>
          <span className="font-medium">
            {resolveSystemLabel({ systems, systemId: systemFilter })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchParams(withoutSystemFilter({ searchParams }), {
                replace: true,
              });
            }}
          >
            Show all systems
          </Button>
        </div>
      )}
      <QueryBoundary
        query={objectivesQuery}
        resource="SLOs"
        kind="table"
      >
        {() => (
        <DataTable
          noun={{ singular: "SLO", plural: "SLOs" }}
          data={rows}
          columns={columns}
          getRowId={(row) => row.objective.id}
          emptyState={
            <EmptyState
              ownsCreateAction
              icon={<Target className="h-10 w-10" />}
              title="No SLOs yet"
              description="An SLO (service level objective) is a reliability target for a system, such as up 99.9% of the time over 30 days. Checkstack tracks how much downtime is left from your health check history."
              actions={
                canCreate ? (
                  <Button onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    New SLO
                  </Button>
                ) : undefined
              }
            />
          }
        />
        )}
      </QueryBoundary>

      {objectives.length > 0 && <MilestoneFeed />}
    </PageLayout>
  );
};

export const SlosPage = wrapInSuspense(SlosPageContent);
