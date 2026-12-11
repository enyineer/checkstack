import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import type { TypedQueryEditorProps } from "@checkstack/dashboards-common";
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { HealthCheckApi } from "../api";
import {
  HEALTH_METRICS,
  HEALTH_METRIC_LABELS,
  HealthMetricSchema,
  type HealthMetricsQuery,
} from "@checkstack/healthcheck-common";

// Radix Select disallows "" as an item value; map the "all"/"any" sentinels.
const ALL_CHECKS = "__all__";
const ANY_ENVIRONMENT = "__any__";

/** Query editor of the `healthcheck.metrics` data source. */
export function HealthMetricsQueryEditor({
  systemId,
  query,
  onChange,
}: TypedQueryEditorProps<HealthMetricsQuery>) {
  const client = usePluginClient(HealthCheckApi);
  const catalogClient = usePluginClient(CatalogApi);
  // Status-level overview (names and ids), so a dashboard author without
  // health check configuration access can still pick a check.
  // `readyData`: picker options only (the "All checks" option stays usable).
  const overview = readyData(
    client.getSystemHealthOverview.useGatedQuery(
      { systemId },
      { enabled: systemId !== "" },
    ),
  );
  const configurations = (overview?.checks ?? []).map((check) => ({
    id: check.configurationId,
    name: check.configurationName,
  }));
  const environments =
    readyData(
      catalogClient.listSystemEnvironments.useGatedQuery(
        { systemId },
        { enabled: systemId !== "" },
      ),
    ) ?? [];

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="grid gap-1.5">
        <Label>Health check</Label>
        <Select
          value={query.configurationId === "" ? ALL_CHECKS : query.configurationId}
          onValueChange={(value) =>
            onChange({
              ...query,
              configurationId: value === ALL_CHECKS ? "" : value,
            })
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Select a check" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_CHECKS}>All checks</SelectItem>
            {configurations.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5">
        <Label>Metric</Label>
        <Select
          value={query.metric}
          onValueChange={(value) => {
            const parsed = HealthMetricSchema.safeParse(value);
            if (parsed.success) onChange({ ...query, metric: parsed.data });
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HEALTH_METRICS.map((m) => (
              <SelectItem key={m} value={m}>
                {HEALTH_METRIC_LABELS[m]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5">
        <Label>Environment</Label>
        <Select
          value={query.environmentId ?? ANY_ENVIRONMENT}
          onValueChange={(value) => {
            const { environmentId: _omit, ...rest } = query;
            onChange(
              value === ANY_ENVIRONMENT
                ? rest
                : { ...rest, environmentId: value },
            );
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY_ENVIRONMENT}>All environments</SelectItem>
            {environments.map((env) => (
              <SelectItem key={env.id} value={env.id}>
                {env.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
