import React, { useMemo } from "react";
import { useNavigate, useParams } from "react-router";
import {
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
import { SLO_TIER_WORD, sloAccess, sloResourceTypes, sloRoutes } from "@checkstack/slo-common";
import { resolveRoute } from "@checkstack/common";
import { SloApi } from "../api";
import {
  describeBudgetRemaining,
  describeMeasures,
  sloIdentity,
} from "../components/sloDisplay.logic";
import { useCheckNames } from "../useCheckNames";
import { CatalogApi, catalogResourceTypes } from "@checkstack/catalog-common";
import { ErrorBudgetBar } from "../components/ErrorBudgetBar";
import { BurnRateIndicator } from "../components/BurnRateIndicator";
import { StreakCounter } from "../components/StreakCounter";
import { AttributionChart } from "../components/AttributionChart";
import { DowntimeTimeline } from "../components/DowntimeTimeline";
import { SloTrendChart } from "../components/SloTrendChart";
import {
  AchievementBadge,
  NoAchievements,
} from "../components/AchievementBadge";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  PageLayout,
  LoadingSpinner,
  StatusBadge,
  EmptyState,
  ListEmptyState,
  QueryBoundary,
  QueryErrorState,
  Skeleton,
  formatPercent,
  HIDDEN_SYSTEM_LABEL,
} from "@checkstack/ui";
import {
  Target,
  Clock,
  Shield,
  TrendingUp,
  Flame,
  Award,
  BarChart3,
  Edit2,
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

  const checkNames = useCheckNames();
  const identity = data?.objective
    ? sloIdentity({
        systemName: systemData?.name ?? HIDDEN_SYSTEM_LABEL,
        measures: describeMeasures({
          healthCheckConfigurationId: data.objective.healthCheckConfigurationId,
          checkName: checkNames.get(
            data.objective.healthCheckConfigurationId ?? "",
          ),
        }),
        target: data.objective.target,
        windowDays: data.objective.windowDays,
      })
    : undefined;
  useBreadcrumbLabel({ routeId: sloRoutes.routes.detail.id, label: identity });

  if (objectiveQuery.state === "loading") {
    return (
      <PageLayout title="SLO Detail">
        <div className="p-12 flex justify-center">
          <LoadingSpinner />
        </div>
      </PageLayout>
    );
  }

  if (objectiveQuery.state === "error") {
    return (
      <PageLayout title="SLO Detail">
        <QueryErrorState
          error={objectiveQuery.error}
          onRetry={() => void objectiveQuery.refetch()}
          resource="SLO"
        />
      </PageLayout>
    );
  }

  if (objectiveQuery.state === "denied") {
    return (
      <PageLayout title="SLO Detail">
        <EmptyState
          title="No access to this SLO"
          description="You do not have access to this SLO. Ask an admin or the team that owns its system for access."
          icon={<Target className="h-10 w-10" />}
        />
      </PageLayout>
    );
  }

  if (objectiveQuery.state !== "ready" || !objectiveQuery.data) {
    return (
      <PageLayout title="SLO Detail">
        <ListEmptyState
          resource="SLO"
          description="This SLO does not exist or has been deleted. It may have been removed by another user or via GitOps."
          icon={<Target className="h-10 w-10" />}
        />
      </PageLayout>
    );
  }

  const { objective, status } = objectiveQuery.data;
  const systemName = systemData?.name ?? HIDDEN_SYSTEM_LABEL;

  return (
    <PageLayout
      title={identity ?? "SLO"}
      subtitle={`Reliability target for ${systemName}`}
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
            <Edit2 className="h-4 w-4" />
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
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <Shield className="w-4 h-4" />
              Current availability
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {status.currentAvailability === null
                ? "—"
                : formatPercent(status.currentAvailability, {
                    alreadyPercent: true,
                    fractionDigits: 2,
                  })}
            </div>
            <div className="text-sm text-muted-foreground mt-1">
              Target: {objective.target}%
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <Clock className="w-4 h-4" />
              Error budget
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {describeBudgetRemaining({
                remainingMinutes: status.errorBudgetRemainingMinutes,
              }).value}
              <span className="text-lg text-muted-foreground"> min left</span>
            </div>
            {status.errorBudgetRemainingMinutes <= 0 && (
              <div className="mt-1 text-sm text-muted-foreground">
                The budget is used up.
              </div>
            )}
            <ErrorBudgetBar
              consumedPercent={100 - status.errorBudgetRemainingPercent}
              warningThreshold={
                objective.burnRateThresholds.warningPercent
              }
              criticalThreshold={
                objective.burnRateThresholds.criticalPercent
              }
              label="Budget consumption"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <TrendingUp className="w-4 h-4" />
              Burn rate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              <BurnRateIndicator burnRate={status.burnRate} />
            </div>
            <div
              className="text-xs text-muted-foreground mt-1"
              title="How fast the error budget is being used"
            >
              1x uses the budget up exactly at the end of the window.
            </div>
            <div className="text-sm text-muted-foreground mt-1">
              {status.isBreaching ? (
                <StatusBadge status="down" label={SLO_TIER_WORD.breaching} />
              ) : status.hasOpenDowntime ? (
                <StatusBadge status="degraded" label={SLO_TIER_WORD.degraded} />
              ) : (
                <StatusBadge status="up" label={SLO_TIER_WORD.healthy} />
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Streak & Achievements Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ReadCard
          read={streaksQuery}
          resource="streaks"
          title="Compliance streak"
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
                Streaks will be calculated after the first daily snapshot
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
              Budget attribution
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AttributionChart
              attribution={status.attribution}
              totalBudgetMinutes={status.errorBudgetTotalMinutes}
            />
          </CardContent>
        </Card>
      )}

      {/* Availability Trend Chart */}
      <ReadCard
        read={snapshotsQuery}
        resource="the availability trend"
        title="Availability trend"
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
        resource="downtime events"
        title="Recent downtime events"
        icon={<Clock className="w-4 h-4" />}
      >
        {({ events }) => <DowntimeTimeline events={events} />}
      </ReadCard>
    </PageLayout>
  );
};

export const SloDetailPage = wrapInSuspense(SloDetailPageContent);
