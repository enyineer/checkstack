import { z } from "zod";
import { decrypt, encrypt, isEncrypted } from "@checkstack/backend-api/host";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { quoteIdentifier } from "../utils/online-index-builds";

/**
 * Operator tooling to re-encrypt every stored at-rest secret onto the CURRENT
 * primary `ENCRYPTION_MASTER_KEY`.
 *
 * ## Why this exists
 *
 * Key rotation is non-breaking at READ time: `decrypt()` trial-decrypts with the
 * primary key, then each `ENCRYPTION_MASTER_KEY_PREVIOUS` key. But as long as a
 * value is still encrypted under an OLD key you can never DROP that old key.
 * This routine walks the stored ciphertext, decrypts it (using whichever
 * configured key authenticates) and re-encrypts it with the primary key, so
 * afterwards the operator can safely remove the demoted key.
 *
 * ## What is covered
 *
 * Every column in {@link CIPHERTEXT_COLUMNS}: all values that are structurally
 * ciphertext (the strict {@link isEncrypted}), at any depth of a JSON column.
 * The walk knows no plugin's Zod schema and needs none.
 * `scripts/reencrypt-coverage.test.ts` fails when code that encrypts with this
 * key appears and its storage was not considered here.
 *
 * ## What is NOT covered
 *
 * - Secrets held in EXTERNAL backends (e.g. HashiCorp Vault). Those are not
 *   encrypted by this module's key at all - rotate them through the backend's
 *   own mechanism.
 * - The `secrets` table of the GitOps plugin. Its rows were copied to the local
 *   secret backend and nothing reads them anymore, so an unreadable value there
 *   must not stop a rotation.
 *
 * ## Safety
 *
 * - It never logs or returns key material, ciphertext or plaintext.
 * - A value is only replaced while it is still the one that was read, so a
 *   change made by a running instance is never overwritten.
 */

/** One database column that holds ciphertext. */
export interface CiphertextColumn {
  /** What an operator calls it. */
  title: string;
  /** The plugin that owns the table; undefined for a table of the core. */
  pluginId?: string;
  table: string;
  /** The columns that name a row. */
  key: string[];
  column: string;
  type: "text" | "jsonb";
}

/**
 * The plugins are named, not imported: this runs from the command line without
 * loading a plugin, and the platform must not depend on them.
 */
export const CIPHERTEXT_COLUMNS: CiphertextColumn[] = [
  {
    title: "Plugin settings",
    table: "plugin_configs",
    key: ["plugin_id", "config_id"],
    column: "data",
    type: "jsonb",
  },
  {
    title: "Local secret store",
    pluginId: "secrets-backend-local",
    table: "secrets",
    key: ["id"],
    column: "encrypted_value",
    type: "text",
  },
  {
    title: "GitOps provider tokens",
    pluginId: "gitops",
    table: "providers",
    key: ["id"],
    column: "auth_token",
    type: "text",
  },
  {
    title: "GitOps provider settings",
    pluginId: "gitops",
    table: "providers",
    key: ["id"],
    column: "config",
    type: "jsonb",
  },
];

export interface ReencryptClient {
  query: (
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

/** What the walk did to one column. */
export interface ReencryptCounts {
  title: string;
  /** False when the owning plugin has never run on this database. */
  installed: boolean;
  /** Rows with a value. */
  scanned: number;
  /** Rows that had at least one ciphertext re-encrypted onto the primary key. */
  reencrypted: number;
  /** Rows without ciphertext. */
  skipped: number;
  /** Rows with a value that no configured key decrypts. Surfaced, never passed over. */
  failed: string[];
  /** Rows that changed while this ran; another run takes them along. */
  changed: string[];
}

/** Every string literal of a JSON text, with its content as group 1. */
const JSON_STRING = /"((?:[^"\\]|\\.)*)"/g;

/**
 * Re-encrypt the ciphertext in one stored value. A JSON column is edited as
 * text, which keeps everything else exactly as it was (key order, numbers a
 * JavaScript number cannot hold); ciphertext needs no escaping in JSON.
 */
export function rotateStoredValue({
  value,
  type,
}: {
  value: string;
  type: CiphertextColumn["type"];
}): { value: string; failed: boolean } {
  let failed = false;
  const rotate = (candidate: string): string => {
    if (!isEncrypted(candidate)) return candidate;
    try {
      return encrypt(decrypt(candidate));
    } catch {
      failed = true;
      return candidate;
    }
  };
  const next =
    type === "text"
      ? rotate(value)
      : value.replaceAll(
          JSON_STRING,
          (_literal, content: string) => `"${rotate(content)}"`,
        );
  return { value: next, failed };
}

async function exists({
  client,
  kind,
  name,
}: {
  client: ReencryptClient;
  kind: "to_regnamespace" | "to_regclass";
  name: string;
}): Promise<boolean> {
  const { rows } = await client.query(`SELECT ${kind}($1) IS NOT NULL AS present`, [
    name,
  ]);
  return rows[0]?.present === true;
}

/** Every column is selected as text; a key column is never null. */
const storedRowsSchema = z.array(z.record(z.string(), z.string()));

async function reencryptColumn({
  client,
  target,
}: {
  client: ReencryptClient;
  target: CiphertextColumn;
}): Promise<ReencryptCounts> {
  const counts: ReencryptCounts = {
    title: target.title,
    installed: true,
    scanned: 0,
    reencrypted: 0,
    skipped: 0,
    failed: [],
    changed: [],
  };
  const schema = quoteIdentifier({
    name:
      target.pluginId === undefined
        ? "public"
        : getPluginSchemaName(target.pluginId),
  });
  if (!(await exists({ client, kind: "to_regnamespace", name: schema }))) {
    return { ...counts, installed: false };
  }
  const table = `${schema}.${quoteIdentifier({ name: target.table })}`;
  // The plugin runs here, so its table must be there: never report success for
  // a store that was not looked at.
  if (!(await exists({ client, kind: "to_regclass", name: table }))) {
    throw new Error(
      `The table ${table} (${target.title}) does not exist. Start this version of Checkstack once, so its migrations run, and try again.`,
    );
  }

  const column = quoteIdentifier({ name: target.column });
  const key = target.key.map((name) => quoteIdentifier({ name }));
  const { rows } = await client.query(
    `SELECT ${key.map((name, index) => `${name}::text AS "k${index}"`).join(", ")}, ${column}::text AS "value"
       FROM ${table} WHERE ${column} IS NOT NULL`,
  );
  counts.scanned = rows.length;
  for (const row of storedRowsSchema.parse(rows)) {
    const id = key.map((_, index) => row[`k${index}`]);
    const before = row.value;
    const { value, failed } = rotateStoredValue({
      value: before,
      type: target.type,
    });
    if (failed) counts.failed.push(id.join("/"));
    if (value === before) {
      if (!failed) counts.skipped += 1;
      continue;
    }
    const updated = await client.query(
      `UPDATE ${table} SET ${column} = $1::${target.type}
        WHERE ${column}::text = $2 AND ${key.map((name, index) => `${name}::text = $${index + 3}`).join(" AND ")}`,
      [value, before, ...id],
    );
    if (updated.rowCount === 1) counts.reencrypted += 1;
    else counts.changed.push(id.join("/"));
  }
  return counts;
}

/**
 * Re-encrypt every stored secret onto the current primary key.
 *
 * Throws when a store that must be there is not, so a caller never reads
 * "nothing to do" from a database it could not look into.
 */
export async function reencryptAllSecrets({
  client,
}: {
  client: ReencryptClient;
}): Promise<{ columns: ReencryptCounts[]; complete: boolean }> {
  const columns: ReencryptCounts[] = [];
  for (const target of CIPHERTEXT_COLUMNS) {
    columns.push(await reencryptColumn({ client, target }));
  }
  if (!columns.some((column, index) => column.installed && CIPHERTEXT_COLUMNS[index].pluginId)) {
    throw new Error(
      "Checkstack has stored nothing in this database. Check that DATABASE_URL names the database Checkstack uses.",
    );
  }
  return {
    columns,
    complete: columns.every(
      ({ failed, changed }) => failed.length === 0 && changed.length === 0,
    ),
  };
}
