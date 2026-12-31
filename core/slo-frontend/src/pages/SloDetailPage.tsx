import React, { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  isObjectMissing,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
  accessApiRef,
  type GatedRead,
} from "@checkstack/frontend-api";
import {
  MissingAccessNotice,
  ResourceManagedBy,
} from "@checkstack/auth-frontend";
import {
  formatAvailability,
  sloAccess,
  sloDowntimeLeftPercent,
  sloResourceTypes,
  sloRoutes,
} from "@checkstack/slo-common";
import { countLabel, resolveRoute } from "@checkstack/common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { sloRowView } from "./sloIndex.logic";
import { SloApi } from "../api";
import {
  describeMeasures,
  downtimeLeftStatus,
  formatDowntimeMinutes,
  paceTone,
  sloIdentity,
} from "../components/sloDisplay.logic";
import { useCheckNames } from "../useCheckNames";
import { CatalogApi, catalogResourceTypes, catalogRoutes } from "@checkstack/catalog-common";
import { StreakCounter } from "../components/StreakCounter";
import { AttributionChart } from "../components/AttributionChart";
import { DowntimeTimeline } from "../components/DowntimeTimeline";
import { SloTrendChart } from "../components/SloTrendChart";
import {
  AchievementBadge,
  NoAchievements,
} from "../components/AchievementBadge";
import {
  NotFound,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  PageLayout,
  QueryBoundary,
  QueryErrorState,
  Skeleton,
  HIDDEN_SYSTEM_LABEL,
  NO_VALUE,
  SloScale,
  StatTile,
  linkClass,
  ActionIcon,
} from "@checkstack/ui";
import {
  Clock,
  Flame,
  Award,
  BarChart3,
  LineChart,
} from "lucide-react";
import { subDays } from "date-fns";

/**
 * A card fed by one read: hidden when the caller may not read it, the error
 * (with retry) when it failed, and the body (which owns its own empty text)
 * only for ready data, so a failed read never reads as "nothing yet".
 */
function ReadCard<TData>({
  read,
  resource,
  title,
  icon,
  children,
}: {
  read: GatedRead<TData>;
  resource: string;
  title: string;
  icon: React.ReactNode;
  children: (data: TData) => React.ReactNode;
}): React.ReactElement {
  if (read.state === "denied") return <></>;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
          {icon}
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <QueryBoundary
          query={read}
          resource={resource}
          loading={<Skeleton className="h-16 w-full" />}
        >
          {children}
        </QueryBoundary>
      </CardContent>
    </Card>
  );
}

const SloDetailPageContent: React.FC = () => {
  const { sloId } = useParams<{ sloId: string }>();
  const sloClient = usePluginClient(SloApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();

  const objectiveQuery = sloClient.getObjective.useGatedQuery(
    { id: sloId ?? "" },
    { enabled: !!sloId },
  );
  const data = readyData(objectiveQuery);
  const systemId = data?.objective?.systemId ?? "";

  const eventsQuery = sloClient.getDowntimeEvents.useGatedQuery(
    { objectiveId: sloId ?? "", limit: 20 },
    { enabled: !!sloId },
  );

  const streaksQuery = sloClient.getStreaks.useGatedQuery({});

  // Gate derived from `getSystem`'s own contract: a viewer who may read the
  // SLO but not its system never fires the guaranteed-403 lookup. The name
  // only labels the page (hidden-system label without it).
  const systemData = readyData(
    catalogClient.getSystem.useGatedQuery(
      { systemId },
      { enabled: systemId !== "" },
    ),
  );

  const achievementsQuery = sloClient.getAchievements.useGatedQuery(
    { systemId },
    { enabled: systemId !== "" },
  );

  const snapshotWindowDays = data?.objective?.windowDays ?? 30;
  const snapshotRange = useMemo(() => ({
    startDate: subDays(new Date(), snapshotWindowDays),
    endDate: new Date(),
  }), [snapshotWindowDays]);

  const snapshotsQuery = sloClient.getDailySnapshots.useGatedQuery(
    {
      objectiveId: sloId ?? "",
      ...snapshotRange,
    },
    { enabled: !!sloId },
  );

  // May the caller edit THIS SLO (global rule, or a role on its system)? Asked
  // for the one id so the page can say why Edit is missing.
  const { canAccess: canManageSlo, loading: manageLoading } =
    accessApi.useResourceAccess({
      accessRule: sloAccess.slo.manage,
      objectType: sloResourceTypes.slo,
      resourceIds: data?.objective ? [data.objective.id] : [],
    });

  // Names of the dependencies that took the system down (the events know ids).
  const systemsData = readyData(catalogClient.listSystems.useGatedQuery({}));
  const systemNames = useMemo(
    () => new Map((systemsData?.systems ?? []).map((system) => [system.id, system.name])),
    [systemsData],
  );

  const checkNames = useCheckNames();
  const checkId = data?.objective?.healthCheckConfigurationId ?? null;
  const checkName =
    data?.status?.healthCheckConfigurationName ?? checkNames.get(checkId ?? "");
  const measures = describeMeasures({ healthCheckConfigurationId: checkId, checkName });
  const identity = data?.objective
    ? sloIdentity({
        systemName: systemData?.name ?? HIDDEN_SYSTEM_LABEL,
        measures,
        target: data.objective.target,
        windowDays: data.objective.windowDays,
      })
    : undefined;
  useBreadcrumbLabel({ routeId: sloRoutes.routes.detail.id, label: identity });

  if (objectiveQuery.state === "loading") {
    return (
      <PageLayout title="SLO" loading loadingKind="detail">
        <></>
      </PageLayout>
    );
  }

  const notFound = (
    <NotFound
      subject="SLO"
      backTo={{ label: "SLOs", to: resolveRoute(sloRoutes.routes.overview) }}
    />
  );
  if (isObjectMissing(objectiveQuery)) return notFound;
  if (objectiveQuery.state === "error") {
    return (
      <PageLayout title="SLO">
        <QueryErrorState
          error={objectiveQuery.error}
          onRetry={() => void objectiveQuery.refetch()}
          resource="SLO"
        />
      </PageLayout>
    );
  }

  if (objectiveQuery.state !== "ready" || !objectiveQuery.data) {
    return notFound;
  }

  const { objective, status } = objectiveQuery.data;
  const view = sloRowView({ status });
  const { warningPercent, criticalPercent, fastBurnMultiplier } =
    objective.burnRateThresholds;
  const days = countLabel({ count: objective.windowDays, singular: "day" });

  return (
    <PageLayout
      title={identity ?? "SLO"}
      status={{ kind: view.kind, label: view.word }}
      meta={
        <span>
          Target for{" "}
          {systemData ? (
            <Link
              to={resolveRoute(catalogRoutes.routes.systemDetail, {
                systemId: objective.systemId,
              })}
              className={linkClass}
            >
              {systemData.name}
            </Link>
          ) : (
            HIDDEN_SYSTEM_LABEL
          )}
          , measured by{" "}
          {checkId && checkNames.has(checkId) ? (
            <Link
              to={resolveRoute(healthcheckRoutes.routes.edit, { configId: checkId })}
              className={linkClass}
            >
              {measures}
            </Link>
          ) : checkId ? (
            (checkName ?? "one health check")
          ) : (
            "all its health checks"
          )}
        </span>
      }
      actions={
        !manageLoading && canManageSlo(objective.id) ? (
          <Button
            variant="secondary"
            onClick={() =>
              void navigate(
                resolveRoute(sloRoutes.routes.edit, { sloId: objective.id }),
              )
            }
          >
            <ActionIcon kind="edit" />
            Edit SLO
          </Button>
        ) : undefined
      }
    >
      {!manageLoading && !canManageSlo(objective.id) && (
        <div className="mb-4">
          <MissingAccessNotice
            subject="this SLO"
            action="edit"
            resourceType={sloResourceTypes.slo}
            resourceId={objective.id}
            inheritedFrom={{
              parentType: catalogResourceTypes.system,
              parentIds: [objective.systemId],
              kind: "configuration",
            }}
          />
        </div>
      )}
      {/* Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatTile
          label={`Up over ${days}`}
          value={
            status.currentAvailability === null
              ? NO_VALUE
              : `${formatAvailability({ value: status.currentAvailability, target: objective.target })}%`
          }
          note={`Target: ${objective.target}%`}
        />

        <StatTile
          label="Downtime left"
          value={
            view.remainingPercent === null
              ? NO_VALUE
              : `${sloDowntimeLeftPercent({ remainingPercent: view.remainingPercent })}%`
          }
          note={
            view.remainingPercent === null
              ? undefined
              : `${formatDowntimeMinutes({ minutes: status.errorBudgetRemainingMinutes })} of the ${formatDowntimeMinutes({ minutes: status.errorBudgetTotalMinutes })} allowed over ${days}`
          }
          footer={
            <SloScale
              remainingPercent={view.remainingPercent}
              status={downtimeLeftStatus({
                kind: view.kind,
                remainingPercent: view.remainingPercent,
                warningPercent,
                criticalPercent,
              })}
            />
          }
        />

        <StatTile
          label="Pace"
          value={view.paceText ?? NO_VALUE}
          tone={
            view.paceText === null
              ? "neutral"
              : paceTone({ burnRate: status.burnRate, fastBurnMultiplier })
          }
          note={`How fast the allowed downtime is used. Within pace, it lasts for the ${days}.`}
        />
      </div>

      {/* Streak & Achievements Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ReadCard
          read={streaksQuery}
          resource="streaks"
          title="Days on target"
          icon={<Flame className="w-4 h-4" />}
        >
          {(streaks) => {
            const streak = streaks.streaks.find(
              (s) => s.objectiveId === objective.id,
            );
            return streak ? (
              <StreakCounter
                currentStreak={streak.currentStreak}
                bestStreak={streak.bestStreak}
              />
            ) : (
              <div className="text-sm text-muted-foreground">
                Counted once a day, starting tomorrow.
              </div>
            );
          }}
        </ReadCard>

        <ReadCard
          read={achievementsQuery}
          resource="achievements"
          title="Achievements"
          icon={<Award className="w-4 h-4" />}
        >
          {({ achievements }) =>
            achievements.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {achievements.map((a) => (
                  <AchievementBadge
                    key={a.id}
                    achievement={a.achievement}
                    unlockedAt={a.unlockedAt}
                  />
                ))}
              </div>
            ) : (
              <NoAchievements />
            )
          }
        </ReadCard>
      </div>

      {/* Attribution Chart */}
      {status.attribution.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <BarChart3 className="w-4 h-4" />
              What used up the allowed downtime
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AttributionChart
              attribution={status.attribution}
              allowedMinutes={status.errorBudgetTotalMinutes}
              countsDependencies={objective.dependencyExclusion === "strict"}
              neverCounted={objective.excludedDependencyIds}
              systemNames={systemNames}
            />
          </CardContent>
        </Card>
      )}

      {/* Availability Trend Chart */}
      <ReadCard
        read={snapshotsQuery}
        resource="the availability trend"
        title="Up per day"
        icon={<LineChart className="w-4 h-4" />}
      >
        {({ snapshots }) => (
          <SloTrendChart snapshots={snapshots} target={objective.target} />
        )}
      </ReadCard>

      <ResourceManagedBy
        resourceType={sloResourceTypes.slo}
        resourceId={objective.id}
        inheritedFrom={{
          parentType: catalogResourceTypes.system,
          parentIds: [objective.systemId],
          kind: "configuration",
        }}
      />

      {/* Downtime Events Timeline */}
      <ReadCard
        read={eventsQuery}
        resource="recent downtime"
        title="Recent downtime"
        icon={<Clock className="w-4 h-4" />}
      >
        {({ events }) => <DowntimeTimeline events={events} systemNames={systemNames} />}
      </ReadCard>
    </PageLayout>
  );
};

export const SloDetailPage = wrapInSuspense(SloDetailPageContent);
