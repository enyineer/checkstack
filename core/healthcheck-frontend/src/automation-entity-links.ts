import { resolveRoute } from "@checkstack/common";
import type {
  AutomationEntityLink,
  AutomationEntityLinkContext,
  AutomationEntityLinkResolver,
  EntityRefKind,
} from "@checkstack/automation-common";
import { HealthCheckApi, healthcheckRoutes } from "@checkstack/healthcheck-common";

/** Links for the health checks among `ids`, from those the caller can read. Pure. */
export function healthCheckLinksFor({
  checks,
  ids,
}: {
  checks: ReadonlyArray<{ id: string; name: string }>;
  ids: readonly string[];
}): Record<string, AutomationEntityLink> {
  const wanted = new Set(ids);
  return Object.fromEntries(
    checks
      .filter((check) => wanted.has(check.id))
      .map((check) => [
        check.id,
        {
          label: check.name,
          href: resolveRoute(healthcheckRoutes.routes.edit, { configId: check.id }),
        },
      ]),
  );
}

/** Lets automation pages write the name of a health check instead of its id. */
export function buildHealthCheckEntityLinkResolvers({
  rpcApi,
}: AutomationEntityLinkContext): Partial<Record<EntityRefKind, AutomationEntityLinkResolver>> {
  return {
    "healthcheck.healthcheck": async (ids) => {
      const { configurations } = await rpcApi.forPlugin(HealthCheckApi).getConfigurations({});
      return healthCheckLinksFor({ checks: configurations, ids });
    },
  };
}
