import { readSystemFilter, withoutSystemFilter } from "@checkstack/common";
import React, { useMemo } from "react";
import { useSearchParams } from "react-router";
import {
  readyData,
  useGlobalScope,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { AnomalyApi, anomalyAlertType } from "@checkstack/anomaly-common";
import { FollowButton } from "@checkstack/notification-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  Button,
  PageLayout,
  Skeleton,
  TabPanel,
  Tabs,
  QueryBoundary,
} from "@checkstack/ui";
import { DetectedAnomalies } from "./DetectedAnomalies";
import { AnomalyRulesTable } from "./AnomalyRulesTable";
import {
  anomaliesTabFromSearch,
  detectedViewFromSearch,
  type AnomaliesTab,
  type DetectedView,
} from "./anomaliesPage.logic";

/**
 * Monitors > Anomalies. Detected: every anomaly the engine found, with an
 * Open / Suppressed / History switch. Rules: which health checks have their
 * own anomaly settings and per-system exceptions. Environment and time come
 * from the top bar; `?system=` narrows to one system (the system page links
 * here with it).
 */
const AnomaliesPageContent: React.FC = () => {
  const anomalyClient = usePluginClient(AnomalyApi);
  const catalogClient = usePluginClient(CatalogApi);
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const scope = useGlobalScope();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = anomaliesTabFromSearch({ search: searchParams });
  const view = detectedViewFromSearch({ search: searchParams });
  const systemId = readSystemFilter({ searchParams });

  const setParam = ({ key, value }: { key: string; value?: string }) => {
    const next = new URLSearchParams(searchParams);
    if (value === undefined) next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const countsQuery = anomalyClient.getAnomalyCounts.useGatedQuery(
    systemId ? { systemIds: [systemId] } : {},
  );
  // Rules are listed per health check the caller may read; the gate keeps a
  // caller with no health-check access from firing a guaranteed 403.
  const rulesQuery = anomalyClient.listAnomalyRules.useGatedQuery({});
  const systemsQuery = catalogClient.listSystems.useGatedQuery({});
  const environmentsQuery = catalogClient.listEnvironments.useGatedQuery({});
  const checksQuery = healthCheckClient.getConfigurations.useGatedQuery({});

  const systemsData = readyData(systemsQuery);
  const environmentsData = readyData(environmentsQuery);
  const checksData = readyData(checksQuery);
  const systemNames = useMemo(
    () =>
      new Map(
        (systemsData?.systems ?? []).map((system) => [
          system.id,
          system.name,
        ]),
      ),
    [systemsData],
  );
  const environmentNames = useMemo(
    () =>
      new Map(
        (environmentsData ?? []).map((environment) => [
          environment.id,
          environment.name,
        ]),
      ),
    [environmentsData],
  );
  const checkNames = useMemo(
    () =>
      new Map(
        (checksData?.configurations ?? []).map((check) => [
          check.id,
          check.name,
        ]),
      ),
    [checksData],
  );
  // Name lookups above are labels (a missing name falls back to a generic
  // label); the rules list itself renders through QueryBoundary below.
  const rulesData = readyData(rulesQuery);
  const rules = useMemo(
    () =>
      Object.values(rulesData?.rules ?? {})
        .filter(
          (rule) =>
            systemId === undefined ||
            rule.exceptions.some((exception) => exception.systemId === systemId),
        )
        .toSorted((a, b) =>
          (checkNames.get(a.configurationId) ?? "").localeCompare(
            checkNames.get(b.configurationId) ?? "",
          ),
        ),
    [rulesData, systemId, checkNames],
  );

  const counts = readyData(countsQuery);
  const tabs = [
    {
      id: "detected",
      label: "Detected",
      count: counts
        ? counts.suspicious === 0
          ? { problems: counts.active }
          : { problems: counts.active, total: counts.active + counts.suspicious }
        : undefined,
    },
    ...(rulesQuery.allowed
      ? [
          {
            id: "rules",
            label: "Settings",
            count: rulesData ? { total: rules.length } : undefined,
          },
        ]
      : []),
  ];

  const systemName = systemId ? systemNames.get(systemId) : undefined;

  return (
    <PageLayout
      title="Anomalies"
      subtitle="Health check results that left their learned baseline"
      actions={<FollowButton everything alertType={anomalyAlertType} />}
    >
      {systemId && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">System</span>
          <span className="font-medium">{systemName ?? "Unknown system"}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setSearchParams(withoutSystemFilter({ searchParams }), {
                replace: true,
              })
            }
          >
            Show all systems
          </Button>
        </div>
      )}
      <Tabs
        items={tabs}
        activeTab={tab}
        onTabChange={(next) =>
          setParam({
            key: "tab",
            value: (next as AnomaliesTab) === "rules" ? "rules" : undefined,
          })
        }
      />
      <TabPanel id="detected" activeTab={tab}>
        <DetectedAnomalies
          view={view}
          onViewChange={(next: DetectedView) =>
            setParam({ key: "view", value: next === "open" ? undefined : next })
          }
          systemId={systemId}
          environmentId={scope.environmentId}
          range={scope.resolved}
          counts={counts}
          systemNames={systemNames}
          checkNames={checkNames}
          environmentNames={environmentNames}
        />
      </TabPanel>
      <TabPanel id="rules" activeTab={tab}>
        <QueryBoundary
          query={rulesQuery}
          resource="anomaly rules"
          loading={<Skeleton className="h-32 w-full" />}
        >
          {() => (
            <AnomalyRulesTable
              rules={rules}
              checkNames={checkNames}
              systemNames={systemNames}
              scope={rulesQuery.state === "ready" ? rulesQuery.scope : "all"}
            />
          )}
        </QueryBoundary>
      </TabPanel>
    </PageLayout>
  );
};

export const AnomaliesPage = wrapInSuspense(AnomaliesPageContent);
