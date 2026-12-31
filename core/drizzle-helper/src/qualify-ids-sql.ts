/**
 * SQL for the data migration that qualifies persisted ids (`memory` ->
 * `queue-memory.memory`) when a domain moves from unqualified to
 * plugin-qualified ids. Migrations are append-only (.claude/rules/migrations.md):
 * generate a NEW migration with the package's `generate` script, then paste the
 * output of this helper into the newly generated file, BEFORE any constraint
 * that depends on the new values, separated by `--> statement-breakpoint`.
 *
 * The statements are idempotent (a row already holding the new id is not
 * touched), so the migration applies cleanly on a fresh database (no rows) and
 * on a populated one.
 */

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function quoteIdentifier({ name }: { name: string }): string {
  if (!IDENTIFIER.test(name)) {
    throw new Error(`Not a safe SQL identifier: "${name}"`);
  }
  return `"${name}"`;
}

function quoteLiteral({ value }: { value: string }): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * One `UPDATE` per `{ from, to }` pair, rewriting `column` of `table`.
 * `schema` is the plugin schema (`plugin_<pluginId>`, see `getPluginSchemaName`).
 * Use `jsonPath` to rewrite a key inside a jsonb column instead of a text column.
 */
export function qualifyIdsSql({
  schema,
  table,
  column,
  mapping,
  jsonKey,
}: {
  schema?: string;
  table: string;
  column: string;
  mapping: ReadonlyArray<{ from: string; to: string }>;
  /** Rewrite the string at `column ->> jsonKey` of a jsonb column. */
  jsonKey?: string;
}): string {
  const target =
    (schema === undefined ? "" : `${quoteIdentifier({ name: schema })}.`) +
    quoteIdentifier({ name: table });
  const col = quoteIdentifier({ name: column });
  const statements = mapping.map(({ from, to }) => {
    if (jsonKey === undefined) {
      return `UPDATE ${target} SET ${col} = ${quoteLiteral({ value: to })} WHERE ${col} = ${quoteLiteral({ value: from })};`;
    }
    const key = quoteLiteral({ value: jsonKey });
    return (
      `UPDATE ${target} SET ${col} = jsonb_set(${col}, ARRAY[${key}], to_jsonb(${quoteLiteral({ value: to })}::text)) ` +
      `WHERE ${col} ->> ${key} = ${quoteLiteral({ value: from })};`
    );
  });
  return statements.join("\n--> statement-breakpoint\n");
}
