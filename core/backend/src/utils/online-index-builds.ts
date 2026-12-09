import fs from "node:fs";
import path from "node:path";
import type { PoolClient } from "pg";
import { z } from "zod";

/**
 * Automatic online index builds for plugin migrations.
 *
 * Drizzle runs every pending migration of a plugin inside ONE transaction, so a
 * plain `CREATE INDEX` on an existing (large) table holds a write-blocking lock
 * for the whole build. Committed migrations are append-only and are written as
 * ordinary drizzle-generated SQL, so the runner fixes this at runtime instead:
 *
 * 1. find the plain `CREATE [UNIQUE] INDEX` statements in the PENDING
 *    migrations whose table already exists,
 * 2. build each one with `CREATE INDEX CONCURRENTLY IF NOT EXISTS` OUTSIDE any
 *    transaction (writers are not blocked), and
 * 3. rewrite that statement to `CREATE ... INDEX IF NOT EXISTS` in the runtime
 *    COPY of the migrations folder, so the transactional migration is a no-op
 *    for it.
 *
 * The committed files are never touched. Drizzle only compares `created_at`
 * (the journal's `when`) of the latest applied migration against each
 * migration's `when` to decide what is pending; the stored `hash` is written but
 * never read back, so the rewritten text recorded for a freshly applied
 * migration cannot disturb already-applied databases or future runs.
 */

const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

const IDENTIFIER = String.raw`(?:"(?:[^"]|"")+"|[A-Za-z_][A-Za-z0-9_$]*)`;
const QUALIFIED = String.raw`${IDENTIFIER}(?:\s*\.\s*${IDENTIFIER})?`;

// Groups: 1 `CREATE `, 2 `UNIQUE `, 3 ` CONCURRENTLY`, 4 ` IF NOT EXISTS`,
// 5 index name, 6 ` ON <table>`, 7 the (possibly schema-qualified) table.
const CREATE_INDEX_PATTERN = new RegExp(
  String.raw`^(\s*CREATE\s+)(UNIQUE\s+)?INDEX(\s+CONCURRENTLY)?(\s+IF\s+NOT\s+EXISTS)?\s+(${IDENTIFIER})(\s+ON\s+(?:ONLY\s+)?(${QUALIFIED}))`,
  "i",
);

const CREATE_TABLE_PATTERN = new RegExp(
  String.raw`^\s*CREATE\s+(?:(?:GLOBAL\s+|LOCAL\s+)?(?:TEMP|TEMPORARY)\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(${QUALIFIED})`,
  "i",
);

/** Split off leading `--` comment lines (drizzle never emits them, hand SQL may). */
function splitLeadingComments({ statement }: { statement: string }): {
  comments: string;
  body: string;
} {
  const match = /^(\s*--[^\n]*\n)+/.exec(statement);
  const comments = match ? match[0] : "";
  return { comments, body: statement.slice(comments.length) };
}

function unquoteIdentifier({ identifier }: { identifier: string }): string {
  const trimmed = identifier.trim();
  return trimmed.startsWith('"')
    ? trimmed.slice(1, -1).replaceAll('""', '"')
    : trimmed.toLowerCase();
}

function splitQualified({ qualified }: { qualified: string }): {
  schema: string | undefined;
  name: string;
} {
  const parts = [...qualified.matchAll(new RegExp(IDENTIFIER, "g"))].map(
    (match) => unquoteIdentifier({ identifier: match[0] }),
  );
  return parts.length === 2
    ? { schema: parts[0], name: parts[1] }
    : { schema: undefined, name: parts[0] };
}

export function quoteIdentifier({ name }: { name: string }): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export interface ParsedCreateIndex {
  indexName: string;
  /** Schema written in the statement, or undefined when it relied on search_path. */
  tableSchema: string | undefined;
  tableName: string;
  unique: boolean;
  concurrently: boolean;
  ifNotExists: boolean;
}

/** Parse one SQL statement; undefined when it is not a `CREATE [UNIQUE] INDEX`. */
export function parseCreateIndex({
  statement,
}: {
  statement: string;
}): ParsedCreateIndex | undefined {
  const match = CREATE_INDEX_PATTERN.exec(
    splitLeadingComments({ statement }).body,
  );
  if (!match) return undefined;
  const table = splitQualified({ qualified: match[7] });
  return {
    indexName: unquoteIdentifier({ identifier: match[5] }),
    tableSchema: table.schema,
    tableName: table.name,
    unique: match[2] !== undefined,
    concurrently: match[3] !== undefined,
    ifNotExists: match[4] !== undefined,
  };
}

/**
 * The same statement with a different creation mode. `concurrently` builds the
 * index online (and idempotently); `if-not-exists` only makes it idempotent.
 */
export function rewriteCreateIndex({
  statement,
  mode,
}: {
  statement: string;
  mode: "concurrently" | "if-not-exists";
}): string {
  const { comments, body } = splitLeadingComments({ statement });
  const match = CREATE_INDEX_PATTERN.exec(body);
  if (!match) {
    throw new Error("rewriteCreateIndex: not a CREATE INDEX statement");
  }
  const whole = match[0];
  const create = match[1];
  const unique = match[2] ?? "";
  const name = match[5];
  const onTable = match[6];
  const modifier = mode === "concurrently" ? " CONCURRENTLY" : "";
  return `${comments}${create}${unique}INDEX${modifier} IF NOT EXISTS ${name}${onTable}${body.slice(whole.length)}`;
}

export interface PendingMigration {
  /** File stem, e.g. `0023_neat_paper_doll`. */
  tag: string;
  /** Statements split on drizzle's breakpoint marker (lossless). */
  statements: string[];
}

export interface OnlineIndexCandidate {
  tag: string;
  statementIndex: number;
  indexName: string;
  tableSchema: string;
  tableName: string;
  unique: boolean;
  concurrentSql: string;
  idempotentSql: string;
}

/**
 * Pick the statements worth building online: plain (not already concurrent)
 * `CREATE [UNIQUE] INDEX` statements whose table is NOT created by the same
 * pending batch (such a table is new and empty, so a transactional build is
 * free). An index name used by several statements is only considered once.
 * Whether the table exists in the database right now is checked by the caller.
 */
export function selectOnlineIndexCandidates({
  migrations,
  defaultSchema,
}: {
  migrations: PendingMigration[];
  defaultSchema: string;
}): OnlineIndexCandidate[] {
  const createdTables = new Set<string>();
  for (const migration of migrations) {
    for (const statement of migration.statements) {
      const match = CREATE_TABLE_PATTERN.exec(
        splitLeadingComments({ statement }).body,
      );
      if (!match) continue;
      const table = splitQualified({ qualified: match[1] });
      createdTables.add(`${table.schema ?? defaultSchema}.${table.name}`);
    }
  }

  const seenIndexes = new Set<string>();
  const candidates: OnlineIndexCandidate[] = [];
  for (const migration of migrations) {
    for (const [statementIndex, statement] of migration.statements.entries()) {
      const parsed = parseCreateIndex({ statement });
      if (!parsed || parsed.concurrently) continue;
      const tableSchema = parsed.tableSchema ?? defaultSchema;
      const indexKey = `${tableSchema}.${parsed.indexName}`;
      if (seenIndexes.has(indexKey)) continue;
      seenIndexes.add(indexKey);
      if (createdTables.has(`${tableSchema}.${parsed.tableName}`)) continue;
      candidates.push({
        tag: migration.tag,
        statementIndex,
        indexName: parsed.indexName,
        tableSchema,
        tableName: parsed.tableName,
        unique: parsed.unique,
        concurrentSql: rewriteCreateIndex({ statement, mode: "concurrently" }),
        idempotentSql: rewriteCreateIndex({
          statement,
          mode: "if-not-exists",
        }),
      });
    }
  }
  return candidates;
}

const journalSchema = z.object({
  entries: z.array(z.object({ tag: z.string(), when: z.number() })),
});

/**
 * The migrations drizzle would run next: journal entries whose `when` is newer
 * than the latest `created_at` in the plugin's `__drizzle_migrations` table
 * (drizzle's own rule, see `PgDialect.migrate` in drizzle-orm 0.45).
 */
export async function readPendingMigrations({
  client,
  schema,
  migrationsFolder,
}: {
  client: Pick<PoolClient, "query">;
  schema: string;
  migrationsFolder: string;
}): Promise<PendingMigration[]> {
  const journal = journalSchema.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(migrationsFolder, "meta", "_journal.json"),
        "utf8",
      ),
    ),
  );

  const tableQualified = `${quoteIdentifier({ name: schema })}.${quoteIdentifier({ name: "__drizzle_migrations" })}`;
  const exists = await client.query<{ present: boolean }>(
    "SELECT to_regclass($1) IS NOT NULL AS present",
    [tableQualified],
  );
  let lastCreatedAt: number | undefined;
  if (exists.rows[0]?.present) {
    const last = await client.query<{ created_at: string | null }>(
      `SELECT created_at FROM ${tableQualified} ORDER BY created_at DESC LIMIT 1`,
    );
    const value = last.rows[0]?.created_at;
    lastCreatedAt =
      value === null || value === undefined ? undefined : Number(value);
  }

  return journal.entries
    .filter(
      (entry) => lastCreatedAt === undefined || lastCreatedAt < entry.when,
    )
    .map((entry) => ({
      tag: entry.tag,
      statements: fs
        .readFileSync(path.join(migrationsFolder, `${entry.tag}.sql`), "utf8")
        .split(STATEMENT_BREAKPOINT),
    }));
}

export interface BuildLogger {
  info: (message: string) => void;
  warn: (message: string, ...rest: unknown[]) => void;
}

async function indexValidity({
  client,
  schema,
  indexName,
}: {
  client: Pick<PoolClient, "query">;
  schema: string;
  indexName: string;
}): Promise<"missing" | "valid" | "invalid"> {
  const result = await client.query<{ indisvalid: boolean }>(
    `SELECT i.indisvalid
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indexrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = $2`,
    [schema, indexName],
  );
  if (result.rows.length === 0) return "missing";
  return result.rows[0].indisvalid ? "valid" : "invalid";
}

async function dropInvalidIndex({
  client,
  schema,
  indexName,
}: {
  client: Pick<PoolClient, "query">;
  schema: string;
  indexName: string;
}): Promise<void> {
  await client.query(
    `DROP INDEX CONCURRENTLY IF EXISTS ${quoteIdentifier({ name: schema })}.${quoteIdentifier({ name: indexName })}`,
  );
}

/**
 * Build one candidate online. Resolves true when a valid index of that name
 * exists afterwards (the transactional migration may then be rewritten to
 * `IF NOT EXISTS`), false when the build was abandoned and the migration must
 * create the index itself (a UNIQUE build over duplicate rows, a column an
 * earlier pending migration still has to add, ...). Never loses data: an
 * abandoned build leaves nothing behind.
 */
async function buildCandidateOnline({
  client,
  candidate,
  logger,
}: {
  client: Pick<PoolClient, "query">;
  candidate: OnlineIndexCandidate;
  logger: BuildLogger;
}): Promise<boolean> {
  const { tableSchema: schema, indexName, tableName } = candidate;
  const label = `${schema}.${indexName} on ${tableName}`;

  // A previous interrupted build leaves an INVALID index behind; IF NOT EXISTS
  // would then skip it and keep a useless index forever.
  if ((await indexValidity({ client, schema, indexName })) === "invalid") {
    logger.warn(`Dropping invalid leftover index ${label} before rebuilding`);
    await dropInvalidIndex({ client, schema, indexName });
  }

  const startedAt = Date.now();
  logger.info(`Building index ${label} online (CONCURRENTLY)...`);
  try {
    await client.query(candidate.concurrentSql);
  } catch (error) {
    // A failed concurrent build can leave an invalid index; remove it so the
    // migration (or the next start) begins clean.
    try {
      await dropInvalidIndex({ client, schema, indexName });
    } catch (cleanupError) {
      logger.warn(`Could not clean up index ${label}`, cleanupError);
    }
    logger.warn(
      `Online build of index ${label} failed${candidate.unique ? " (UNIQUE: duplicate rows are the usual cause)" : ""}; the migration will build it in its transaction instead`,
      error,
    );
    return false;
  }

  if ((await indexValidity({ client, schema, indexName })) !== "valid") {
    await dropInvalidIndex({ client, schema, indexName });
    logger.warn(
      `Index ${label} was not valid after the online build; the migration will build it in its transaction instead`,
    );
    return false;
  }
  logger.info(`Built index ${label} in ${Date.now() - startedAt} ms`);
  return true;
}

export interface OnlineIndexBuildArgs {
  /** Pinned client with the plugin's strict search_path already set. */
  client: Pick<PoolClient, "query">;
  schema: string;
  /**
   * The runtime COPY of the plugin's drizzle folder. Rewritten in place, so it
   * must be disposable (never pass the committed folder).
   */
  migrationsFolder: string;
  logger: BuildLogger;
}

/**
 * Build the pending plain `CREATE INDEX` statements of existing tables online
 * and make their migration statements idempotent. Must run on a connection
 * that is NOT inside a transaction, before drizzle's migrator, while holding
 * the plugin's migration lock. Returns the names of the indexes built online.
 */
export async function buildPendingIndexesOnline({
  client,
  schema,
  migrationsFolder,
  logger,
}: OnlineIndexBuildArgs): Promise<string[]> {
  const pending = await readPendingMigrations({
    client,
    schema,
    migrationsFolder,
  });
  const candidates = selectOnlineIndexCandidates({
    migrations: pending,
    defaultSchema: schema,
  });

  const built: OnlineIndexCandidate[] = [];
  for (const candidate of candidates) {
    const present = await client.query<{ present: boolean }>(
      "SELECT to_regclass($1) IS NOT NULL AS present",
      [
        `${quoteIdentifier({ name: candidate.tableSchema })}.${quoteIdentifier({ name: candidate.tableName })}`,
      ],
    );
    // A table the batch creates (or renames into place) later is not here
    // yet: nothing to build online.
    if (!present.rows[0]?.present) continue;
    if (await buildCandidateOnline({ client, candidate, logger })) {
      built.push(candidate);
    }
  }

  const byTag = new Map<string, OnlineIndexCandidate[]>();
  for (const candidate of built) {
    byTag.set(candidate.tag, [...(byTag.get(candidate.tag) ?? []), candidate]);
  }
  for (const [tag, rewrites] of byTag) {
    const statements = [...pending.find((m) => m.tag === tag)!.statements];
    for (const rewrite of rewrites) {
      statements[rewrite.statementIndex] = rewrite.idempotentSql;
    }
    fs.writeFileSync(
      path.join(migrationsFolder, `${tag}.sql`),
      statements.join(STATEMENT_BREAKPOINT),
      "utf8",
    );
  }
  return built.map((candidate) => candidate.indexName);
}
