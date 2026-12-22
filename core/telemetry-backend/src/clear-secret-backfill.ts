import { and, eq, sql } from "drizzle-orm";
import type {
  AdvisoryLockService,
  Logger,
  SafeDatabase,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import type { TelemetrySourceRegistry } from "./extension-points";
import * as schema from "./schema";
import { telemetrySources } from "./schema";
import {
  clearSecretValue,
  listSecretFields,
  secretMarker,
  sourceSecretKeyParts,
} from "./secrets";

/**
 * Boot step: move every source secret that is stored IN THE CLEAR into the
 * internal secret store, leaving its marker. Such rows were written while the
 * platform could not see that a field is a secret (a plugin installed at
 * runtime by an older release). Nobody has to open or save the source.
 *
 * Runs on every boot: a row with markers or references only is skipped, so a
 * re-run after an interruption finishes the rest. One pod runs it at a time, and
 * a row is only rewritten while it still holds the config that was read. A row
 * that fails is logged and still works (its value is used as stored).
 */
export async function moveClearSourceSecrets({
  db,
  sourceRegistry,
  internalSecrets,
  advisoryLock,
  logger,
}: {
  db: SafeDatabase<typeof schema>;
  sourceRegistry: Pick<TelemetrySourceRegistry, "get">;
  internalSecrets: InternalSecretsService;
  advisoryLock: Pick<AdvisoryLockService, "tryAcquire">;
  logger: Pick<Logger, "info" | "warn">;
}): Promise<string[]> {
  const lock = await advisoryLock.tryAcquire("telemetry:clear-secret-backfill");
  if (!lock) return [];
  const moved: string[] = [];
  try {
    const rows = await db
      .select({
        id: telemetrySources.id,
        sourceTypeId: telemetrySources.sourceTypeId,
        config: telemetrySources.config,
      })
      .from(telemetrySources);
    for (const row of rows) {
      const type = sourceRegistry.get(row.sourceTypeId);
      if (!type) continue;
      try {
        const next: Record<string, unknown> = { ...row.config };
        for (const field of listSecretFields(type.config.schema)) {
          const value = clearSecretValue({
            value: row.config[field],
            sourceId: row.id,
            field,
          });
          if (value === undefined) continue;
          const parts = sourceSecretKeyParts({ sourceId: row.id, field });
          // A value already there was saved after this row was read: it is newer.
          if ((await internalSecrets.get({ parts })) === undefined) {
            await internalSecrets.set({ parts, value });
          }
          next[field] = secretMarker({ sourceId: row.id, field });
        }
        if (JSON.stringify(next) === JSON.stringify(row.config)) continue;
        await db
          .update(telemetrySources)
          .set({ config: next })
          .where(
            and(
              eq(telemetrySources.id, row.id),
              sql`${telemetrySources.config} = ${JSON.stringify(row.config)}::jsonb`,
            ),
          );
        moved.push(row.id);
      } catch (error) {
        logger.warn(
          `telemetry: could not move the secrets of source ${row.id} into the secret store; it is tried again at the next start: ${extractErrorMessage(error)}`,
        );
      }
    }
    if (moved.length > 0) {
      logger.info(
        `telemetry: moved the secrets of ${moved.length} source(s) into the secret store.`,
      );
    }
    return moved;
  } finally {
    await lock.release();
  }
}
