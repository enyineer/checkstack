#!/usr/bin/env bun
/**
 * Operator command: re-encrypt every stored at-rest secret onto the CURRENT
 * primary `ENCRYPTION_MASTER_KEY`.
 *
 * After rotating the encryption key:
 *   1. Generate a new key.
 *   2. Set `ENCRYPTION_MASTER_KEY` to the NEW key and move the OLD key into
 *      `ENCRYPTION_MASTER_KEY_PREVIOUS` (comma-separated if more than one).
 *   3. Run this command - it decrypts every stored value with whichever
 *      configured key authenticates and re-encrypts it with the new primary.
 *   4. Once it says so, drop the old key from `ENCRYPTION_MASTER_KEY_PREVIOUS`.
 *
 * What it covers is `CIPHERTEXT_COLUMNS` in `src/services/reencrypt-secrets.ts`.
 *
 * Run:
 *   ENCRYPTION_MASTER_KEY=<new> \
 *   ENCRYPTION_MASTER_KEY_PREVIOUS=<old> \
 *   DATABASE_URL=postgres://... \
 *   bun run core/backend/scripts/reencrypt-secrets.ts
 *
 * Never logs key material, ciphertext, or plaintext - only counts and the row
 * identifiers of failures.
 */
import { extractErrorMessage } from "@checkstack/common";
import { adminPool, lockPool } from "../src/db";
import { rootLogger } from "../src/logger";
import { reencryptAllSecrets } from "../src/services/reencrypt-secrets";

const main = async (): Promise<boolean> => {
  rootLogger.info("Re-encrypting all at-rest secrets onto the primary key...");
  const { columns, complete } = await reencryptAllSecrets({ client: adminPool });

  for (const { title, installed, ...counts } of columns) {
    if (!installed) {
      rootLogger.info(`${title}: not used on this installation`);
      continue;
    }
    rootLogger.info(title, {
      ...counts,
      failed: counts.failed.length,
      changed: counts.changed.length,
    });
    if (counts.failed.length > 0) {
      rootLogger.error(
        `${title}: some values cannot be decrypted with ANY configured key. Do NOT drop the previous key; look into these rows.`,
        { rows: counts.failed },
      );
    }
    if (counts.changed.length > 0) {
      rootLogger.warn(
        `${title}: some rows changed while this ran. Run the command again before you drop the previous key.`,
        { rows: counts.changed },
      );
    }
  }
  if (complete) {
    rootLogger.info(
      "All secrets re-encrypted onto the primary key. You can now drop the old key from ENCRYPTION_MASTER_KEY_PREVIOUS.",
    );
  }
  return complete;
};

try {
  process.exitCode = (await main()) ? 0 : 1;
} catch (error: unknown) {
  rootLogger.error(
    `Re-encryption run failed. Do NOT drop the previous key: ${extractErrorMessage(error)}`,
  );
  process.exitCode = 1;
} finally {
  await Promise.allSettled([adminPool.end(), lockPool.end()]);
}
