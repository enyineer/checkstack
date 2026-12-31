import type { DisplayNameNamespace } from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";

/**
 * The display-name namespaces the health-check plugin OWNS (see the developer
 * guide: "Display names for ids"). Every screen that only knows a collector, a
 * check type or a result field by id shows `<DefinitionName namespace id />`
 * with one of these, never the id.
 *
 * - `collector`: id = qualified collector id ("metricstream.metric-window").
 * - `healthCheckStrategy`: id = qualified strategy id ("healthcheck-http.http").
 * - `resultField`: id = {@link resultFieldId} (collector id and result field key).
 *
 * All three read ONE open endpoint (`getDefinitionNames`): display names only,
 * so a viewer of a problem needs no management right to see them.
 */

/** The id of a result field in the `resultField` namespace. */
export function resultFieldId({
  collectorId,
  field,
}: {
  collectorId: string;
  field: string;
}): string {
  return `${collectorId}::${field}`;
}

/** Split a {@link resultFieldId}; `undefined` when it is not one. */
export function parseResultFieldId({
  id,
}: {
  id: string;
}): { collectorId: string; field: string } | undefined {
  const at = id.indexOf("::");
  if (at <= 0 || at + 2 >= id.length) return undefined;
  return { collectorId: id.slice(0, at), field: id.slice(at + 2) };
}

export const healthcheckDisplayNames: DisplayNameNamespace[] = [
  {
    namespace: "collector",
    noun: "check item",
    resolve: async ({ ids, client }) => {
      const names = await client(HealthCheckApi).getDefinitionNames.call({ collectorIds: ids });
      return Object.fromEntries(
        Object.entries(names.collectors).map(([id, entry]) => [id, entry.displayName]),
      );
    },
  },
  {
    namespace: "healthCheckStrategy",
    noun: "check type",
    resolve: async ({ ids, client }) => {
      const names = await client(HealthCheckApi).getDefinitionNames.call({ strategyIds: ids });
      return names.strategies;
    },
  },
  {
    namespace: "resultField",
    noun: "result field",
    resolve: async ({ ids, client }) => {
      const parsed = ids.flatMap((id) => {
        const parts = parseResultFieldId({ id });
        return parts ? [{ id, ...parts }] : [];
      });
      const names = await client(HealthCheckApi).getDefinitionNames.call({
        collectorIds: [...new Set(parsed.map((part) => part.collectorId))],
      });
      return Object.fromEntries(
        parsed.flatMap(({ id, collectorId, field }) => {
          const label = names.collectors[collectorId]?.fields[field];
          return label ? [[id, label] as const] : [];
        }),
      );
    },
  },
];
