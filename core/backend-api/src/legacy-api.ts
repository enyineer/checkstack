import { isBrandedInstance } from "@checkstack/common";
import { z } from "zod";

/**
 * Keeping API clients written for Checkstack 0.x working.
 *
 * 0.x served every procedure at `/api/<plugin>/<procedure>` (and `/rest/...`).
 * 1.0 addresses procedures at `/api/<plugin>/v1/...`, and its own clients (the
 * app, satellites, the 1.0 SDK) only ever use those versioned paths. The
 * unversioned path is therefore what a script, CI job or SDK from before the
 * upgrade calls, and it answers the way 0.x did: a renamed procedure is still
 * found, a renamed input field is still understood, and a response still holds
 * the fields it had. A procedure whose feature is gone answers with what to do
 * instead.
 *
 * A plugin lists its translations in `src/legacy-api.ts` and passes them to
 * `rpc.registerRouter({ router, contract, legacyApi })`. The versioned path never
 * reads them. `scripts/legacy-api-coverage.test.ts` compares the 0.149.0
 * contracts with the current ones and fails when a difference is not listed.
 * Only 0.x needs this: from 1.0 on a breaking change is a new contract version.
 */

/**
 * Call a current procedure as the client that made the legacy request: same
 * credentials, same authorization, same errors. `procedure` is a procedure of
 * the same plugin, or `<plugin>.<procedure>`.
 */
export type LegacyCall = (args: { procedure: string; input?: unknown }) => Promise<unknown>;

/** Serves one 0.x procedure with calls to current ones. */
export type LegacyProcedure = (args: { input: unknown; call: LegacyCall }) => Promise<unknown>;

export type LegacyApi = Readonly<Record<string, LegacyProcedure>>;

const LEGACY_PROCEDURE_GONE_ERROR_BRAND = Symbol.for(
  "checkstack.backend-api.LegacyProcedureGoneError",
);

/** Answered as `410 Gone` with this message. */
export class LegacyProcedureGoneError extends Error {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [LEGACY_PROCEDURE_GONE_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: LegacyProcedureGoneError,
      brand: LEGACY_PROCEDURE_GONE_ERROR_BRAND,
      value,
    });
  }

  constructor({ message }: { message: string }) {
    super(message);
    this.name = "LegacyProcedureGoneError";
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** The procedure only changed its name. */
export function legacyRename({ to }: { to: string }): LegacyProcedure {
  return ({ input, call }) => call({ procedure: to, input });
}

/**
 * The procedure `to` renamed input fields (`{ configId: "configurationId" }`).
 * A field already sent under its new name wins.
 */
export function legacyInputFields({
  to,
  fields,
}: {
  to: string;
  fields: Readonly<Record<string, string>>;
}): LegacyProcedure {
  return ({ input, call }) => {
    const record = asRecord(input);
    if (!record) return call({ procedure: to, input });
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      const renamed = fields[key];
      if (renamed === undefined) next[key] = value;
      else if (record[renamed] === undefined) next[renamed] = value;
    }
    return call({ procedure: to, input: next });
  };
}

/** The procedure took a bare id string and takes `{ id }` now. */
export function legacyBareId({ to }: { to: string }): LegacyProcedure {
  return ({ input, call }) =>
    call({ procedure: to, input: typeof input === "string" ? { id: input } : input });
}

/** The procedure's response lost fields a 0.x client reads; `add` puts them back. */
export function legacyOutput({
  to,
  add,
}: {
  to: string;
  add: (output: unknown) => unknown;
}): LegacyProcedure {
  return async ({ input, call }) => add(await call({ procedure: to, input }));
}

/** `add` for a record: the record plus the returned fields. */
export function withFields(
  fields: (record: Record<string, unknown>) => Record<string, unknown>,
): (output: unknown) => unknown {
  return (output) => {
    const record = asRecord(output);
    return record ? { ...fields(record), ...record } : output;
  };
}

/** `add` for a list of records: every item plus the returned fields. */
export function withItemFields(
  fields: (record: Record<string, unknown>) => Record<string, unknown>,
): (output: unknown) => unknown {
  const add = withFields(fields);
  return (output) => (Array.isArray(output) ? output.map((item) => add(item)) : output);
}

/** A REST query string carries the limit as text. */
const listLimitSchema = z.coerce.number().int().positive().optional();

/**
 * A list procedure that became paginated. A client that sends no `limit` still
 * gets everything, under the key 0.x used (`{ incidents: [...] }`), or as the
 * bare list when `key` is absent.
 */
export function legacyWholeList({ to, key }: { to: string; key?: string }): LegacyProcedure {
  const PAGE = 100;
  /** The most a 0.x list ever returned in practice; stops a runaway client. */
  const MAX_ITEMS = 5000;
  return async ({ input, call }) => {
    const request = asRecord(input) ?? {};
    const limit = listLimitSchema.safeParse(request.limit);
    // The current procedure answers a page, and refuses a limit that is none.
    if (request.offset !== undefined || !limit.success) return call({ procedure: to, input });
    const wanted = Math.min(limit.data ?? MAX_ITEMS, MAX_ITEMS);
    const items: unknown[] = [];
    let first: Record<string, unknown> | undefined;
    for (let offset = 0; offset < wanted; offset += PAGE) {
      const page = asRecord(
        await call({
          procedure: to,
          input: { ...request, limit: Math.min(PAGE, wanted - offset), offset },
        }),
      );
      const rows = Array.isArray(page?.items) ? page.items : [];
      first ??= page;
      items.push(...rows);
      if (rows.length < PAGE) break;
    }
    return key === undefined ? items : { ...first, items, [key]: items };
  };
}

/** The feature is gone; `message` says what replaces it. */
export function legacyGone({ message }: { message: string }): LegacyProcedure {
  return () => Promise.reject(new LegacyProcedureGoneError({ message }));
}
