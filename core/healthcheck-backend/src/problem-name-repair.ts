/**
 * One-time upgrade step: release candidates stored a record's id as its name in
 * some health-check problems. Names them, closed ones too. Idempotent; a record
 * that no longer exists reads as "Unknown environment" (and so on).
 */
import type { InferClient } from "@checkstack/common";
import { unknownName } from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { HealthProblemHandle } from "./problem-reporter";
import { correctHealthProblemWording } from "./problem-names";
import * as schema from "./schema";
import { healthCheckConfigurations } from "./schema";

function byId(records: ReadonlyArray<{ id: string; name: string }>) {
  return new Map(records.map(({ id, name }) => [id, name]));
}

export async function repairHealthProblemNames({
  db,
  handle,
  catalogClient,
}: {
  db: SafeDatabase<typeof schema>;
  handle: Pick<HealthProblemHandle, "correctWording">;
  catalogClient: Pick<InferClient<typeof CatalogApi>, "listSystems" | "listEnvironments">;
}): Promise<number> {
  const [checks, { systems }, environments] = await Promise.all([
    db
      .select({ id: healthCheckConfigurations.id, name: healthCheckConfigurations.name })
      .from(healthCheckConfigurations),
    catalogClient.listSystems(),
    catalogClient.listEnvironments(),
  ]);
  const [check, system, environment] = [byId(checks), byId(systems), byId(environments)];
  return handle.correctWording({
    correct: (stored) =>
      correctHealthProblemWording({
        stored,
        known: {
          checkName: check.get(stored.key.configurationId) ?? unknownName({ thing: "check" }),
          systemName: system.get(stored.key.systemId) ?? unknownName({ thing: "system" }),
          environmentName:
            environment.get(stored.key.environmentId ?? "") ??
            unknownName({ thing: "environment" }),
        },
      }),
  });
}
