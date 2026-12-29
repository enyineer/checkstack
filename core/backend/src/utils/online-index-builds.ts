import fs from "node:fs";
import path from "node:path";
import type { PoolClient } from "pg";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";

/**
 * Automatic online index builds for plugin migrations.
 *
 * A migration runs inside a transaction, so a plain `CREATE INDEX` on an
 * existing (large) table holds a write-blocking lock for the whole build. Committed migrations are append-only and are written as
 * ordinary drizzle-generated SQL, so the runner fixes this at runtime instead:
 *
 * 1. find the plain `CREATE [UNIQUE] INDEX` statements in the PENDING
 *    migrations whose table already exists,
 * 2. when such an index covers a column that a pending single-action
 *    `ALTER TABLE ... ADD COLUMN` adds, run that statement first as
 *    `ADD COLUMN IF NOT EXISTS` (a quick catalog change), so the column exists
 *    when the index is built,
 * 3. build each index with `CREATE INDEX CONCURRENTLY IF NOT EXISTS` OUTSIDE
 *    any transaction (writers are not blocked), and
 * 4. rewrite the index statements to their `IF NOT EXISTS` form in the runtime
 *    COPY of the migrations folder, and take the ADD COLUMN out of it, so the
 *    transactional migration is a no-op for them.
 *
 * A UNIQUE index is the exception when a pending statement writes the table's
 * rows before the index is created (a renumbering, a de-duplication): the index
 * belongs AFTER that write, so the transactional migration keeps it. Built
 * early, it would make a write that swaps values between rows fail, because
 * Postgres checks a unique index row by row. What an earlier version left behind
 * by building such an index early is cleaned up first, so a database whose
 * migration failed that way continues on the next start.
 *
 * An index that a pending statement drops or renames before creating it anew is
 * left alone completely: the one in the database is the released one, which that
 * statement expects to find.
 *
 * The committed files are never touched. Drizzle only compares `created_at`
 * (the journal's `when`) of the latest applied migration against each
 * migration's `when` to decide what is pending; the stored `hash` is written but
 * never read back, so the rewritten text recorded for a freshly applied
 * migration cannot disturb already-applied databases or future runs.
 */

const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

/** Stands in for a statement that ran ahead of its migration. */
const ALREADY_RAN = "\n-- Ran ahead of this migration.\nSELECT 1;\n";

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

// Groups: 1 `ALTER TABLE [IF EXISTS] [ONLY] <table> ADD COLUMN `, 2 the table,
// 3 `IF NOT EXISTS `, 4 the column, 5 the rest (type, default, constraints),
// which starts with whitespace since a column always has a type.
const ADD_COLUMN_PATTERN = new RegExp(
  String.raw`^(\s*ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(${QUALIFIED})\s+ADD\s+COLUMN\s+)(IF\s+NOT\s+EXISTS\s+)?(${IDENTIFIER})(\s[\s\S]*)$`,
  "i",
);

const ALTER_TABLE_PATTERN = new RegExp(
  String.raw`^\s*ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(${QUALIFIED})`,
  "i",
);

/** A statement that drops or renames something: never reorder around it. */
const DROP_OR_RENAME_PATTERN = /\b(?:DROP\s+COLUMN|RENAME)\b/i;

/** A statement that drops or renames anything at all. */
const DROP_OR_RENAME_ANY_PATTERN = /\b(?:DROP|RENAME)\b/i;

/** A referential action (`ON DELETE CASCADE`), which is not a write itself. */
const REFERENTIAL_ACTION_PATTERN = /\bON\s+(?:DELETE|UPDATE)\b/gi;

/** SQL that changes rows, also inside a CTE or a `DO` block. */
const ROW_WRITE_PATTERN =
  /\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM|MERGE\s+INTO|TRUNCATE)\b/i;

/**
 * True when `statement` changes rows and names `tableName` anywhere (also in a
 * string literal of dynamic SQL). A table that is only read counts as well:
 * being wrong that way costs an online build, never a failed migration.
 */
function mayWriteTable({
  statement,
  tableName,
}: {
  statement: string;
  tableName: string;
}): boolean {
  const sql = withoutComments({ statement }).replaceAll(
    REFERENTIAL_ACTION_PATTERN,
    "",
  );
  return ROW_WRITE_PATTERN.test(sql) && mentionsName({ sql, name: tableName });
}

/**
 * True when `statement` drops or renames something and names `indexName`. Being
 * wrong costs an online build, never a failed migration.
 */
function mayRemoveIndex({
  statement,
  indexName,
}: {
  statement: string;
  indexName: string;
}): boolean {
  const sql = withoutComments({ statement });
  return (
    DROP_OR_RENAME_ANY_PATTERN.test(sql) &&
    mentionsName({ sql, name: indexName })
  );
}

function withoutComments({ statement }: { statement: string }): string {
  return statement.replaceAll(/--[^\n]*/g, "");
}

/** True when `sql` names `name` anywhere, also inside a string literal. */
function mentionsName({ sql, name }: { sql: string; name: string }): boolean {
  const text = sql.toLowerCase();
  const wanted = name.toLowerCase();
  // A name that is not one plain word (quoted, with a space) is matched as text.
  return /^[a-z0-9_$]+$/.test(wanted)
    ? new Set<string>(text.match(/[a-z0-9_$]+/g)).has(wanted)
    : text.includes(wanted);
}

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

/**
 * The identifiers a SQL fragment mentions (quoted ones verbatim, bare words
 * lower-cased), skipping string literals. Used to find the columns an index
 * definition names; a keyword that happens to equal a column name only makes
 * the analysis more careful, never less.
 */
export function mentionedIdentifiers({ sql }: { sql: string }): Set<string> {
  const found = new Set<string>();
  const token = /'(?:[^']|'')*'|"((?:[^"]|"")+)"|([A-Za-z_][A-Za-z0-9_$]*)/g;
  for (const match of sql.matchAll(token)) {
    if (match[1] !== undefined) found.add(match[1].replaceAll('""', '"'));
    else if (match[2] !== undefined) found.add(match[2].toLowerCase());
  }
  return found;
}

/** True when `sql` has a comma outside parentheses, literals and identifiers. */
function hasTopLevelComma({ sql }: { sql: string }): boolean {
  let depth = 0;
  let quote: string | undefined;
  for (const char of sql) {
    if (quote) {
      if (char === quote) quote = undefined;
      continue;
    }
    switch (char) {
      case "'":
      case '"': {
        quote = char;
        break;
      }
      case "(": {
        depth += 1;
        break;
      }
      case ")": {
        depth -= 1;
        break;
      }
      case ",": {
        if (depth === 0) return true;
        break;
      }
    }
  }
  return false;
}

export interface ParsedAddColumn {
  tableSchema: string | undefined;
  tableName: string;
  columnName: string;
}

/**
 * Parse a single-action `ALTER TABLE <t> ADD COLUMN <c> ...` (the form drizzle
 * emits); undefined for anything else, including several actions in one
 * statement.
 */
export function parseAddColumn({
  statement,
}: {
  statement: string;
}): ParsedAddColumn | undefined {
  const match = ADD_COLUMN_PATTERN.exec(
    splitLeadingComments({ statement }).body,
  );
  if (!match || hasTopLevelComma({ sql: match[5] })) return undefined;
  const table = splitQualified({ qualified: match[2] });
  return {
    tableSchema: table.schema,
    tableName: table.name,
    columnName: unquoteIdentifier({ identifier: match[4] }),
  };
}

/** The same ADD COLUMN made idempotent (`ADD COLUMN IF NOT EXISTS`). */
export function rewriteAddColumnIfNotExists({
  statement,
}: {
  statement: string;
}): string {
  const { comments, body } = splitLeadingComments({ statement });
  const match = ADD_COLUMN_PATTERN.exec(body);
  if (!match) {
    throw new Error("rewriteAddColumnIfNotExists: not an ADD COLUMN statement");
  }
  return `${comments}${match[1]}IF NOT EXISTS ${match[4]}${match[5]}`;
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

/** A pending `ADD COLUMN` that an online index build runs first. */
export interface PendingAddColumn {
  tag: string;
  statementIndex: number;
  columnName: string;
  /** `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...`, so it can run again. */
  idempotentSql: string;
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
  /**
   * Columns of the index that the pending batch adds to the existing table, in
   * batch order. They are added before the online build.
   */
  addColumns: PendingAddColumn[];
  /**
   * True for a UNIQUE index whose table an earlier pending statement writes: it
   * is not built online, the migration creates it after that write.
   */
  afterPendingWrite: boolean;
  /**
   * True when an earlier pending statement drops or renames an index of this
   * name: the migration replaces the index itself, and one that exists now is
   * not a leftover.
   */
  replacesExisting: boolean;
}

interface StatementRef {
  tag: string;
  statementIndex: number;
  statement: string;
}

/**
 * Pick the statements worth building online: plain (not already concurrent)
 * `CREATE [UNIQUE] INDEX` statements whose table is NOT created by the same
 * pending batch (such a table is new and empty, so a transactional build is
 * free). An index name used by several statements is only considered once.
 *
 * An index may cover a column that the batch adds to the existing table with
 * a single-action `ALTER TABLE ... ADD COLUMN`, in the same migration or an
 * earlier pending one. That statement is attached to the candidate so the
 * caller adds the column before the online build. When another earlier
 * pending `ALTER TABLE` of that table drops or renames something and names
 * the column, adding it early could change the result, so the index is left
 * to the transactional migration. Whether the table exists in the database
 * right now is checked by the caller.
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

  const tableKey = ({
    schema,
    name,
  }: {
    schema: string | undefined;
    name: string;
  }): string => `${schema ?? defaultSchema}.${name}`;

  const seenIndexes = new Set<string>();
  const candidates: OnlineIndexCandidate[] = [];
  // Every statement before the current one, in batch order.
  const earlier: StatementRef[] = [];
  for (const migration of migrations) {
    for (const [statementIndex, statement] of migration.statements.entries()) {
      const ref = { tag: migration.tag, statementIndex, statement };
      const addColumns = indexCandidateColumns({
        statement,
        earlier,
        seenIndexes,
        createdTables,
        tableKey,
      });
      earlier.push(ref);
      if (addColumns === undefined) continue;
      const parsed = parseCreateIndex({ statement });
      if (!parsed) continue;
      const tableSchema = parsed.tableSchema ?? defaultSchema;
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
        addColumns,
        afterPendingWrite:
          parsed.unique &&
          earlier.some((other) =>
            mayWriteTable({
              statement: other.statement,
              tableName: parsed.tableName,
            }),
          ),
        replacesExisting: earlier.some((other) =>
          mayRemoveIndex({
            statement: other.statement,
            indexName: parsed.indexName,
          }),
        ),
      });
    }
  }
  return candidates;
}

/**
 * For a statement that is an online-build candidate, the pending ADD COLUMN
 * statements it depends on (possibly none); undefined when the statement is
 * not a candidate at all.
 */
function indexCandidateColumns({
  statement,
  earlier,
  seenIndexes,
  createdTables,
  tableKey,
}: {
  statement: string;
  earlier: StatementRef[];
  seenIndexes: Set<string>;
  createdTables: Set<string>;
  tableKey: (args: { schema: string | undefined; name: string }) => string;
}): PendingAddColumn[] | undefined {
  const parsed = parseCreateIndex({ statement });
  if (!parsed || parsed.concurrently) return undefined;
  const indexKey = tableKey({
    schema: parsed.tableSchema,
    name: parsed.indexName,
  });
  if (seenIndexes.has(indexKey)) return undefined;
  seenIndexes.add(indexKey);
  const table = tableKey({ schema: parsed.tableSchema, name: parsed.tableName });
  if (createdTables.has(table)) return undefined;

  const body = splitLeadingComments({ statement }).body;
  const head = CREATE_INDEX_PATTERN.exec(body);
  const indexed = mentionedIdentifiers({
    sql: head ? body.slice(head[0].length) : body,
  });

  const addColumns: PendingAddColumn[] = [];
  const otherAlters: string[] = [];
  for (const ref of earlier) {
    const altered = ALTER_TABLE_PATTERN.exec(
      splitLeadingComments({ statement: ref.statement }).body,
    );
    if (!altered) continue;
    const target = splitQualified({ qualified: altered[1] });
    if (tableKey({ schema: target.schema, name: target.name }) !== table) {
      continue;
    }
    const added = parseAddColumn({ statement: ref.statement });
    if (added && indexed.has(added.columnName)) {
      addColumns.push({
        tag: ref.tag,
        statementIndex: ref.statementIndex,
        columnName: added.columnName,
        idempotentSql: rewriteAddColumnIfNotExists({
          statement: ref.statement,
        }),
      });
    } else {
      otherAlters.push(ref.statement);
    }
  }

  const addedNames = addColumns.map((column) => column.columnName);
  // The same column added twice means it is dropped in between: not ours to
  // reorder.
  if (new Set(addedNames).size !== addedNames.length) return undefined;
  for (const other of otherAlters) {
    if (!DROP_OR_RENAME_PATTERN.test(other)) continue;
    const mentioned = mentionedIdentifiers({ sql: other });
    if (addedNames.some((name) => mentioned.has(name))) return undefined;
  }
  return addColumns;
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

async function dropIndexOnline({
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
 * SQLSTATEs of "that object does not exist (yet)": undefined_column,
 * undefined_table, undefined_object (a type, an operator class) and
 * undefined_function.
 */
const MISSING_OBJECT_CODES = new Set(["42703", "42P01", "42704", "42883"]);

const pgErrorSchema = z.object({ code: z.string(), message: z.string() });

function isMissingObjectError({ error }: { error: unknown }): boolean {
  const parsed = pgErrorSchema.safeParse(error);
  return parsed.success && MISSING_OBJECT_CODES.has(parsed.data.code);
}

function errorMessage({ error }: { error: unknown }): string {
  return extractErrorMessage(error, String(error));
}

/**
 * Add the pending columns an index needs, ahead of the migration, as
 * `ADD COLUMN IF NOT EXISTS`. Resolves the ADD COLUMN statements that ran (the
 * caller rewrites exactly those in the copy, so the migration does not add
 * them a second time) and whether every column is now there. A statement that
 * cannot run yet (its type or a referenced table is created by the batch) is
 * left to the migration.
 */
async function addColumnsEarly({
  client,
  candidate,
  alreadyAdded,
  logger,
}: {
  client: Pick<PoolClient, "query">;
  candidate: OnlineIndexCandidate;
  /** Statement keys (`tag:index`) mapped to whether their early run worked. */
  alreadyAdded: Map<string, boolean>;
  logger: BuildLogger;
}): Promise<{ ran: PendingAddColumn[]; ready: boolean }> {
  const ran: PendingAddColumn[] = [];
  let ready = true;
  for (const column of candidate.addColumns) {
    const key = `${column.tag}:${column.statementIndex}`;
    const known = alreadyAdded.get(key);
    if (known !== undefined) {
      ready &&= known;
      continue;
    }
    if (!ready) continue;
    const label = `${candidate.tableSchema}.${candidate.tableName}.${column.columnName}`;
    try {
      await client.query(column.idempotentSql);
      alreadyAdded.set(key, true);
      ran.push(column);
      logger.info(
        `Added column ${label} ahead of migration ${column.tag} so index ${candidate.indexName} can be built online`,
      );
    } catch (error) {
      alreadyAdded.set(key, false);
      ready = false;
      logger.info(
        `Column ${label} cannot be added ahead of migration ${column.tag} (${errorMessage({ error })}); the migration builds index ${candidate.indexName} in its transaction`,
      );
    }
  }
  return { ran, ready };
}

/**
 * Take back what an earlier attempt left of an index that the migration creates
 * itself, after a pending write. The migration is still pending, so an index of
 * that name can only be such a leftover, which would make the write fail, unless
 * the migration replaces an older index of the same name: that one stays.
 * Resolves the ADD COLUMN statements whose column is already there, for the
 * caller to make idempotent.
 */
async function cleanUpEarlyBuild({
  client,
  candidate,
  logger,
}: {
  client: Pick<PoolClient, "query">;
  candidate: OnlineIndexCandidate;
  logger: BuildLogger;
}): Promise<PendingAddColumn[]> {
  const { tableSchema: schema, tableName, indexName } = candidate;
  if (
    !candidate.replacesExisting &&
    (await indexValidity({ client, schema, indexName })) !== "missing"
  ) {
    logger.warn(
      `Dropping index ${schema}.${indexName}, left by an interrupted upgrade; the migration creates it after changing the rows of ${tableName}`,
    );
    await dropIndexOnline({ client, schema, indexName });
  }
  const present: PendingAddColumn[] = [];
  for (const column of candidate.addColumns) {
    const existing = await client.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = $2 AND column_name = $3
       ) AS present`,
      [schema, tableName, column.columnName],
    );
    if (existing.rows[0]?.present) present.push(column);
  }
  return present;
}

/**
 * Build one candidate online. Resolves true when a valid index of that name
 * exists afterwards (the transactional migration may then be rewritten to
 * `IF NOT EXISTS`), false when the build was abandoned and the migration must
 * create the index itself (a UNIQUE build over duplicate rows, an object a
 * pending statement still has to create, ...). Never loses data: an abandoned
 * build leaves nothing behind.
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
    await dropIndexOnline({ client, schema, indexName });
  }

  const startedAt = Date.now();
  logger.info(`Building index ${label} online (CONCURRENTLY)...`);
  try {
    await client.query(candidate.concurrentSql);
  } catch (error) {
    // A failed concurrent build can leave an invalid index; remove it so the
    // migration (or the next start) begins clean.
    try {
      await dropIndexOnline({ client, schema, indexName });
    } catch (cleanupError) {
      logger.warn(`Could not clean up index ${label}`, cleanupError);
    }
    if (isMissingObjectError({ error })) {
      // The index needs something a pending statement creates (a column the
      // analysis could not add early, a type, a function): an expected
      // dependency, not a data problem.
      logger.info(
        `Index ${label} depends on an object the pending migrations create first (${errorMessage({ error })}); the migration builds it in its transaction`,
      );
      return false;
    }
    logger.warn(
      `Online build of index ${label} failed${candidate.unique ? " (UNIQUE: duplicate rows are the usual cause)" : ""}; the migration will build it in its transaction instead`,
      error,
    );
    return false;
  }

  if ((await indexValidity({ client, schema, indexName })) !== "valid") {
    await dropIndexOnline({ client, schema, indexName });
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
 * (adding first any column of theirs that a pending ADD COLUMN creates) and
 * make those statements idempotent in the copy. Must run on a connection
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
  // Every statement that now ran outside the migration, as its idempotent form.
  const rewrites: { tag: string; statementIndex: number; sql: string }[] = [];
  const alreadyAdded = new Map<string, boolean>();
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

    if (candidate.afterPendingWrite || candidate.replacesExisting) {
      for (const column of await cleanUpEarlyBuild({
        client,
        candidate,
        logger,
      })) {
        rewrites.push({
          tag: column.tag,
          statementIndex: column.statementIndex,
          sql: column.idempotentSql,
        });
      }
      continue;
    }

    const columns = await addColumnsEarly({
      client,
      candidate,
      alreadyAdded,
      logger,
    });
    // A column that ran early is committed: the migration must not add it
    // again, whatever happens to the index below. Not even as `IF NOT EXISTS`:
    // an ALTER TABLE locks the table for reads too, also when it changes
    // nothing, and a migration often fills the new column next.
    for (const column of columns.ran) {
      rewrites.push({
        tag: column.tag,
        statementIndex: column.statementIndex,
        sql: ALREADY_RAN,
      });
    }
    if (!columns.ready) continue;

    if (await buildCandidateOnline({ client, candidate, logger })) {
      built.push(candidate);
      rewrites.push({
        tag: candidate.tag,
        statementIndex: candidate.statementIndex,
        sql: candidate.idempotentSql,
      });
    }
  }

  const byTag = new Map<string, typeof rewrites>();
  for (const rewrite of rewrites) {
    byTag.set(rewrite.tag, [...(byTag.get(rewrite.tag) ?? []), rewrite]);
  }
  for (const [tag, tagRewrites] of byTag) {
    const statements = [...pending.find((m) => m.tag === tag)!.statements];
    for (const rewrite of tagRewrites) {
      statements[rewrite.statementIndex] = rewrite.sql;
    }
    fs.writeFileSync(
      path.join(migrationsFolder, `${tag}.sql`),
      statements.join(STATEMENT_BREAKPOINT),
      "utf8",
    );
  }
  return built.map((candidate) => candidate.indexName);
}
