import type { z } from "zod";
import { collectSecretReferenceNames } from "@checkstack/secrets-common";
import { walkSecretFields } from "@checkstack/secrets-backend";
import {
  isHealthcheckSecretMarker,
  type CollectorConfigEntry,
} from "@checkstack/healthcheck-common";
import { REDACTED_VALUE } from "./config-change-log";
import type { ConfigChangeEntry } from "./schema";

/**
 * Secret changes for the health-check change log.
 *
 * The change log diffs REDACTED configurations, which blank every `x-secret`
 * field, so an edit that only touches a secret used to leave no trace. This
 * adds the two things that are safe to show, NEVER a value:
 *
 * - `secrets`: the NAMES of `${{ secrets.NAME }}` references the check uses
 *   before and after (a reference is a pointer, not a value);
 * - one entry per inline secret field the editor submitted with a new value,
 *   shown as `[redacted]` -> `[secret updated]` (the stored marker is stable,
 *   so the change is only visible in the submitted body).
 */

/** What an updated inline secret reads as; the value itself is never kept. */
export const SECRET_UPDATED_VALUE = "[secret updated]";

/** The slice of a configuration the secret diff reads (the STORED shape). */
interface StoredConfigurationSlice {
  config: Record<string, unknown>;
  collectors?: CollectorConfigEntry[] | undefined;
}

/** The submitted body of an update (what the editor or API sent). */
interface IncomingConfigurationSlice {
  config?: Record<string, unknown> | undefined;
  collectors?: CollectorConfigEntry[] | undefined;
}

/** Paths of inline secret fields in `value` that carry a NEW plaintext value. */
async function findUpdatedInlineSecrets({
  schema,
  value,
  pathPrefix,
}: {
  schema: z.ZodTypeAny;
  value: Record<string, unknown>;
  pathPrefix: string;
}): Promise<string[]> {
  const paths: string[] = [];
  await walkSecretFields({
    value,
    schema,
    visit: async ({ path, value: fieldValue }) => {
      const isBlank = fieldValue.length === 0;
      const isKeep = isHealthcheckSecretMarker(fieldValue);
      const isReference = collectSecretReferenceNames({ value: fieldValue })
        .length > 0;
      if (!isBlank && !isKeep && !isReference) {
        paths.push(`${pathPrefix}.${path}`);
      }
      return fieldValue;
    },
  });
  return paths;
}

function namesOf(configuration: StoredConfigurationSlice): string[] {
  return collectSecretReferenceNames({
    value: {
      config: configuration.config,
      collectors: (configuration.collectors ?? []).map((entry) => entry.config),
    },
  });
}

/**
 * The secret-related entries of one configuration update. `before` / `after`
 * are the STORED shapes (references and markers intact); `incoming` is the
 * submitted body when there is one (GitOps passes none: its YAML either
 * carries a reference, visible in `after`, or an inline literal that is
 * extracted into the same stable marker).
 */
export async function buildSecretChanges({
  strategySchema,
  getCollectorSchema,
  before,
  after,
  incoming,
}: {
  strategySchema: z.ZodTypeAny | undefined;
  getCollectorSchema: (collectorId: string) => z.ZodTypeAny | undefined;
  before: StoredConfigurationSlice;
  after: StoredConfigurationSlice;
  incoming?: IncomingConfigurationSlice;
}): Promise<ConfigChangeEntry[]> {
  const changes: ConfigChangeEntry[] = [];

  const namesBefore = namesOf(before);
  const namesAfter = namesOf(after);
  if (namesBefore.join("\u0000") !== namesAfter.join("\u0000")) {
    changes.push({
      path: "secrets",
      before: namesBefore.length > 0 ? namesBefore.join(", ") : null,
      after: namesAfter.length > 0 ? namesAfter.join(", ") : null,
    });
  }

  if (incoming) {
    const updated: string[] = [];
    if (incoming.config && strategySchema) {
      updated.push(
        ...(await findUpdatedInlineSecrets({
          schema: strategySchema,
          value: incoming.config,
          pathPrefix: "config",
        })),
      );
    }
    for (const entry of incoming.collectors ?? []) {
      const schema = getCollectorSchema(entry.collectorId);
      if (!schema) continue;
      updated.push(
        ...(await findUpdatedInlineSecrets({
          schema,
          value: entry.config,
          pathPrefix: `collectors.${entry.id}.config`,
        })),
      );
    }
    for (const path of updated) {
      changes.push({
        path,
        before: REDACTED_VALUE,
        after: SECRET_UPDATED_VALUE,
      });
    }
  }
  return changes;
}
