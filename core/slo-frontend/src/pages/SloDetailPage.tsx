import React, { useMemo } from "react";
import { useNavigate, useParams } from "react-router";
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
import { SLO_TIER_WORD, sloAccess, sloResourceTypes, sloRoutes } from "@checkstack/slo-common";
import { resolveRoute } from "@checkstack/common";
import { SloApi } from "../api";
import {
  classifyBurnRate,
  describeBudgetRemaining,
  describeMeasures,
  sloIdentity,
} from "../components/sloDisplay.logic";
import { useCheckNames } from "../useCheckNames";
import { CatalogApi, catalogResourceTypes } from "@checkstack/catalog-common";
import { ErrorBudgetBar } from "../components/ErrorBudgetBar";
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
  LoadingSpinner,
  QueryBoundary,
  QueryErrorState,
  Skeleton,
  formatPercent,
  HIDDEN_SYSTEM_LABEL,
  NO_VALUE,
  StatTile,
  ActionIcon,
  type Tone,
} from "@checkstack/ui";
import {
  Clock,
  Flame,
  Award,
  BarChart3,
  LineChart,
} from "lucide-react";
import { subDays } from "date-fns";

const BURN_RATE_TONE: Record<ReturnType<typeof classifyBurnRate>, Tone> = {
  unknown: "neutral",
  good: "success",
  warn: "neutral",
  bad: "danger",
};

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
      <PageLayout title="SLO">
        <div className="p-12 flex justify-center">
          <LoadingSpinner />
        </div>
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
  const systemName = systemData?.name ?? HIDDEN_SYSTEM_LABEL;

  return (
    <PageLayout
      title={identity ?? "SLO"}
      status={
        status.isBreaching
          ? { kind: "down", label: SLO_TIER_WORD.breaching }
          : status.hasOpenDowntime
            ? { kind: "degraded", label: SLO_TIER_WORD.degraded }
            : { kind: "up", label: SLO_TIER_WORD.healthy }
      }
      subtitle={`Reliability target for ${systemName}.`}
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
          label="Current availability"
          value={
            status.currentAvailability === null
              ? NO_VALUE
              : formatPercent(status.currentAvailability, {
                  alreadyPercent: true,
                  fractionDigits: 2,
                })
          }
          note={`Target: ${objective.target}%`}
        />

        <StatTile
          label="Error budget"
          value={`${
            describeBudgetRemaining({
              remainingMinutes: status.errorBudgetRemainingMinutes,
            }).value
          } min left`}
          note={
            status.errorBudgetRemainingMinutes <= 0
              ? "The budget is used up."
              : undefined
          }
          footer={
            <ErrorBudgetBar
              consumedPercent={100 - status.errorBudgetRemainingPercent}
              warningThreshold={objective.burnRateThresholds.warningPercent}
              criticalThreshold={objective.burnRateThresholds.criticalPercent}
              label="Budget consumption"
            />
          }
        />

        <StatTile
          label="Burn rate"
          value={
            status.burnRate === null ? NO_VALUE : `${status.burnRate.toFixed(1)}x`
          }
          tone={BURN_RATE_TONE[classifyBurnRate({ burnRate: status.burnRate })]}
          hoverTitle="How fast the error budget is being used"
          note="1x uses the budget up exactly at the end of the window."
        />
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
