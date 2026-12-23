import { useNavigate, useParams } from "react-router";
import {
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { BackLink, PageLayout } from "@checkstack/ui";
import { HealthCheckApi } from "../api";
import { HealthCheckRunsPanel } from "../components/HealthCheckRunsPanel";

/**
 * `/health-checks/:configId/runs`: every run of ONE health check, across the
 * systems it runs on, newest first (final UX critique H3: a saved check had
 * no way to reach its runs). Each row names its system and opens the run.
 */
function CheckRunsPageContent() {
  const { configId = "" } = useParams<{ configId: string }>();
  const navigate = useNavigate();
  const accessApi = useApi(accessApiRef);
  const healthCheckClient = usePluginClient(HealthCheckApi);
  // The same manager capability as the run history pages: a team grant on a
  // check or manage on a system lets a caller in; the backend scopes the runs.
  const { allowed, loading } = accessApi.useCanAccessType({
    accessRule: healthCheckAccess.configuration.manage,
    objectType: healthCheckResourceTypes.configuration,
    parentType: catalogResourceTypes.system,
  });
  // `readyData`: the title only (a generic title while unknown).
  const configuration = readyData(
    healthCheckClient.getConfiguration.useGatedQuery(
      { id: configId },
      { enabled: configId !== "" },
    ),
  );
  useBreadcrumbLabel({ routeId: healthcheckRoutes.routes.edit.id, label: configuration?.name });

  return (
    <PageLayout
      title={configuration ? `Runs of ${configuration.name}` : "Health check runs"}
      subtitle="Every run of this health check on every system it runs on, newest first."
      loading={loading}
      allowed={allowed}
      actions={
        <BackLink onClick={() => navigate(resolveRoute(healthcheckRoutes.routes.edit, { configId }))}>
          Back to the health check
        </BackLink>
      }
    >
      <HealthCheckRunsPanel configurationId={configId} />
    </PageLayout>
  );
}

export const CheckRunsPage = wrapInSuspense(CheckRunsPageContent);
