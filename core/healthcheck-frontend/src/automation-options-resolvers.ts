import type {
  AutomationOptionsResolver,
  AutomationOptionsResolverContext,
} from "@checkstack/automation-common";
import {
  HealthCheckApi,
  HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER,
} from "@checkstack/healthcheck-common";

/** Automation-editor picker over the health-check configurations the user can read. */
export function buildHealthCheckAutomationResolvers({
  rpcApi,
}: AutomationOptionsResolverContext): Record<string, AutomationOptionsResolver> {
  return {
    [HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER]: async () => {
      const { configurations } = await rpcApi
        .forPlugin(HealthCheckApi)
        .getConfigurations();
      return configurations
        .map((configuration) => ({ value: configuration.id, label: configuration.name }))
        .toSorted((a, b) => a.label.localeCompare(b.label));
    },
  };
}
