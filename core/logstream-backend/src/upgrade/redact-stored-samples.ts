/**
 * Upgrade step: samples stored before they were redacted still hold the
 * credentials of their line. Rewrites them in `log_patterns.sample_body` and in
 * the detail of `new_pattern` events.
 *
 * Resumable and safe on several pods: a redacted row has nothing left to redact,
 * and a row is only updated while it still holds what was read. Running again
 * also catches rows an old pod wrote during a rolling update.
 */

import type { SafeDatabase } from "@checkstack/backend-api";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { redactSecretTokens } from "../drain/masking";
import * as schema from "../schema";
import { logImportantEvents, logPatterns } from "../schema";

const BATCH = 500;

/** Cheap database-side filter for rows that could hold a credential. */
const CANDIDATE =
  "(eyJ|_live_|_test_|sk-|gh[pousr]_|github_pat_|xox[baprs]-|glpat-|AKIA|ASIA|ckls_|[Bb][Ee][Aa][Rr][Ee][Rr])";

const SampledDetailSchema = z.looseObject({ sample: z.string() });

export async function redactStoredSamples({
  db,
  batchSize = BATCH,
}: {
  db: SafeDatabase<typeof schema>;
  batchSize?: number;
}): Promise<{ patterns: number; events: number }> {
  let patterns = 0;
  for (let after = ""; ; ) {
    const rows = await db
      .select({ id: logPatterns.id, sample: logPatterns.sampleBody })
      .from(logPatterns)
      .where(
        and(
          gt(logPatterns.id, after),
          sql`${logPatterns.sampleBody} ~ ${CANDIDATE}`,
        ),
      )
      .orderBy(asc(logPatterns.id))
      .limit(batchSize);
    for (const row of rows) {
      const redacted = redactSecretTokens({ text: row.sample });
      if (redacted === row.sample) continue;
      await db
        .update(logPatterns)
        .set({ sampleBody: redacted })
        .where(
          and(eq(logPatterns.id, row.id), eq(logPatterns.sampleBody, row.sample)),
        );
      patterns += 1;
    }
    if (rows.length < batchSize) break;
    after = rows.at(-1)!.id;
  }

  let events = 0;
  for (let after: string | undefined; ; ) {
    const rows = await db
      .select({ id: logImportantEvents.id, detail: logImportantEvents.detail })
      .from(logImportantEvents)
      .where(
        and(
          after === undefined ? undefined : gt(logImportantEvents.id, after),
          eq(logImportantEvents.type, "new_pattern"),
          sql`${logImportantEvents.detail}->>'sample' ~ ${CANDIDATE}`,
        ),
      )
      .orderBy(asc(logImportantEvents.id))
      .limit(batchSize);
    for (const row of rows) {
      const detail = SampledDetailSchema.safeParse(row.detail);
      if (!detail.success) continue;
      const redacted = redactSecretTokens({ text: detail.data.sample });
      if (redacted === detail.data.sample) continue;
      await db
        .update(logImportantEvents)
        .set({ detail: { ...detail.data, sample: redacted } })
        .where(eq(logImportantEvents.id, row.id));
      events += 1;
    }
    if (rows.length < batchSize) break;
    after = rows.at(-1)!.id;
  }
  return { patterns, events };
}
