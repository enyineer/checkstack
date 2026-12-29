import { and, eq, sql } from "drizzle-orm";
import type {
  AdvisoryLockService,
  SafeDatabase,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import { isSecretReference } from "@checkstack/secrets-common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import type { TelemetrySourceRegistry } from "./extension-points";
import * as schema from "./schema";
import { telemetrySources } from "./schema";
import {
  clearSecretValue,
  isSecretMarkerFor,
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
 * The other way round, a `${{ secrets.NAME }}` reference an older release put into
 * the secret store goes back into the row, where secret usage finds it.
 *
 * Runs on every boot: a row with markers or references only is skipped, so a
 * re-run after an interruption finishes the rest. One pod runs it at a time, and
 * a row is only rewritten while it still holds the config that was read. A row
 * that fails is logged, still works (its value is used as stored) and makes
 * the step throw at the end, so it is tried again (`runUpgradeStep`).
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
  let left = 0;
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
        const referenceParts: string[][] = [];
        for (const field of listSecretFields(type.config.schema)) {
          const parts = sourceSecretKeyParts({ sourceId: row.id, field });
          if (isSecretMarkerFor({ value: row.config[field], sourceId: row.id, field })) {
            const held = await internalSecrets.get({ parts });
            if (held !== undefined && isSecretReference(held)) {
              next[field] = held;
              referenceParts.push(parts);
            }
            continue;
          }
          const value = clearSecretValue({
            value: row.config[field],
            sourceId: row.id,
            field,
          });
          if (value === undefined) continue;
          // A value already there was saved after this row was read: it is newer.
          if ((await internalSecrets.get({ parts })) === undefined) {
            await internalSecrets.set({ parts, value });
          }
          next[field] = secretMarker({ sourceId: row.id, field });
        }
        if (JSON.stringify(next) === JSON.stringify(row.config)) continue;
        const changed = await db
          .update(telemetrySources)
          .set({ config: next })
          .where(
            and(
              eq(telemetrySources.id, row.id),
              sql`${telemetrySources.config} = ${JSON.stringify(row.config)}::jsonb`,
            ),
          )
          .returning({ id: telemetrySources.id });
        if (changed.length === 0) continue;
        for (const parts of referenceParts) await internalSecrets.delete({ parts });
        moved.push(row.id);
      } catch (error) {
        left += 1;
        logger.warn(
          `telemetry: could not move the secrets of source ${row.id} into the secret store; it keeps working as stored: ${extractErrorMessage(error)}`,
        );
      }
    }
    if (moved.length > 0) {
      logger.info(
        `telemetry: updated how the secrets of ${moved.length} source(s) are stored.`,
      );
    }
    if (left > 0) throw new Error(`the secrets of ${left} source(s) are left`);
    return moved;
  } finally {
    await lock.release();
  }
}
