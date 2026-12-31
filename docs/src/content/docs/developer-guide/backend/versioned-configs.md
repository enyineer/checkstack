---
title: "Versioned configs"
description: "Change the shape of a stored config without breaking existing installs: versions, migration chains and how old values are read."
---

A stored config outlives the code that wrote it. `Versioned` names the shape of a config, its version and the steps that carry an older value to the current shape, so an upgrade reads everything an earlier release stored and nobody has to enter it again.

## Core concepts

### `Versioned<T>`

The unified API for handling versioned data:

```typescript
import { Versioned, migrationChain } from "@checkstack/common";

// Define your versioned type
const configType = new Versioned({
  version: 2,
  schema: configSchemaV2,
  migrations: migrationChain<ConfigV1>().step(v1ToV2Migration),
});

// Parse stored data (auto-migrates and validates)
const config = await configType.parse(storedRecord);

// Create new versioned data
const record = configType.create({ url: "...", method: "GET" });
```

### `VersionedRecord<T>`

A simple interface for versioned data stored in the database:

```typescript
interface VersionedRecord<T> {
  /** Schema version of this record */
  version: number;
  /** The actual data payload */
  data: T;
  /** When the last migration was applied (if any) */
  migratedAt?: Date;
  /** Original version before any migrations were applied */
  originalVersion?: number;
}
```

### `VersionedPluginRecord<T>`

Extends `VersionedRecord` with plugin context:

```typescript
interface VersionedPluginRecord<T> extends VersionedRecord<T> {
  /** Plugin ID that owns this configuration */
  pluginId: string;
}
```

### Migration

One step that transforms data from one version to the next. You never pass a
bare array of these: steps are chained with `migrationChain` (see
[Migration chains](#migration-chains)), which type-checks each step against
the previous one.

```typescript
interface Migration<TFrom, TTo> {
  /** Version this migration upgrades FROM */
  fromVersion: number;
  /** Version this migration upgrades TO (must be fromVersion + 1) */
  toVersion: number;
  /** Human-readable description */
  description: string;
  /** Migration function */
  migrate: (data: TFrom) => TTo | Promise<TTo>;
}
```

## Basic usage

### 1. Define your schema

```typescript
import { z } from "zod";

export const httpCheckConfigSchema = z.object({
  url: z.url().max(2048).describe("URL to check"),
  timeout: z.number().int().min(100).max(600_000).default(5000).describe("Timeout in ms"),
  method: z.enum(["GET", "POST", "HEAD"]).default("GET").describe("HTTP method"),
});

export type HttpCheckConfig = z.infer<typeof httpCheckConfigSchema>;
```

### 2. Create a versioned type

```typescript
export const httpCheckConfig = new Versioned({
  version: 1,
  schema: httpCheckConfigSchema,
  // No `migrations` yet: a v1 config has nothing to migrate.
});
```

### 3. Use it in a health check strategy

```typescript
import {
  HealthCheckStrategyBase,
  type HealthCheckConnectParams,
} from "@checkstack/healthcheck-backend-api";

export class HttpHealthCheckStrategy extends HealthCheckStrategyBase<
  HttpCheckConfig,
  HttpTransportClient,
  HttpResult,
  typeof httpAggregatedFields
> {
  id = "http";
  label = "HTTP health check";

  // Use the Versioned instance for type-safe schema handling. The base
  // class validates every stored config against it before `connect` runs.
  config = httpCheckConfig;

  protected async connect({ config, signal }: HealthCheckConnectParams<HttpCheckConfig>) {
    // `config` is already validated and typed
    return openHttpClient({ config, signal });
  }
  // ... the other members: category, connectionIsTheCheck, example, transport, result, aggregatedResult, mergeResult
}
```

### 4. Create and parse data

```typescript
// Create new versioned data
const record = httpCheckConfig.create({
  url: "https://example.com",
  timeout: 5000,
  method: "GET",
});

// Store in database
await db.insert(configs).values({ data: record });

// Later: load and parse (migrates an older version)
const [row] = await db.select().from(configs).where(eq(configs.id, id));
const config = await httpCheckConfig.parse(row.data);
```

## Change a stored shape

You need a new version when an old value no longer parses or changes its meaning: a renamed or removed field, a new required field, another unit. A new `.optional()` field or one with `.default(...)` needs neither a version nor a migration.

### Add a required field

**Version 1:**
```typescript
export const configV1 = z.object({
  url: z.url().max(2048).describe("URL to check"),
  timeout: z.number().int().min(100).max(600_000).describe("Timeout in ms"),
});
export type ConfigV1 = z.infer<typeof configV1>;
```

**Version 2:** Add `method` field
```typescript
export const configV2 = z.object({
  url: z.url().max(2048).describe("URL to check"),
  timeout: z.number().int().min(100).max(600_000).describe("Timeout in ms"),
  method: z.enum(["GET", "POST", "HEAD"]).describe("HTTP method"),
});
export type ConfigV2 = z.infer<typeof configV2>;
```

### Add the migration and bump the version

```typescript
export const httpCheckConfig = new Versioned({
  version: 2,
  schema: configV2,
  migrations: migrationChain<ConfigV1>().step({
    fromVersion: 1,
    toVersion: 2,
    description: "Add HTTP method field",
    // `data` is ConfigV1; the result must be what `configV2` accepts.
    migrate: (data) => ({ ...data, method: "GET" as const }),
  }),
});
```

## Migration chains

`migrationChain<V1>()` starts a chain from the declared version-1 shape;
every `.step(...)` receives the previous step's output, and the chain's type
follows the last step. `Versioned` requires the chain to END in the shape its
schema accepts (`z.input` of the schema, so fields with a `.default()` may be
omitted). A step that reads a field the previous version does not have, or a
chain whose last step produces the wrong shape, is a compile error:

```typescript
export const configV4 = z.object({
  url: z.url().max(2048),
  method: z.enum(["GET", "POST", "HEAD"]),
  headers: z.record(z.string(), z.string()),
  timeoutMs: z.number().int().min(100).max(600_000),
});

export const httpCheckConfig = new Versioned({
  version: 4,
  schema: configV4,
  migrations: migrationChain<ConfigV1>({
    // Real version-1 values, for your tests.
    examples: [{ url: "https://example.com", timeout: 5 }],
  })
    .step({
      fromVersion: 1,
      toVersion: 2,
      description: "Add HTTP method",
      migrate: (v1) => ({ ...v1, method: "GET" as const }),
    })
    .step({
      fromVersion: 2,
      toVersion: 3,
      description: "Add headers support",
      migrate: (v2) => ({ ...v2, headers: {} }),
    })
    .step({
      fromVersion: 3,
      toVersion: 4,
      description: "Rename timeout to timeoutMs",
      migrate: (v3) => ({
        url: v3.url,
        method: v3.method,
        headers: v3.headers,
        timeoutMs: v3.timeout * 1000,
      }),
    }),
});
```

The same chain type is used everywhere a versioned shape is declared:
`defineSettings({ migrations })`, an auth strategy's `config.migrations`, and an
aggregated result's `migrations`.

### Declared examples

Pass `examples` to `migrationChain` with real version-1 values (typed as
`V1`), and parse each one in a test with `parseAssumingV1`. A step that mangles
real old data then fails your test instead of a user's first read after the
upgrade. In this repository `scripts/versioned-migration-examples.test.ts` does
that for every registered `Versioned`.

### Idempotent reshapers on unversioned blobs

A config stored unversioned is read as version 1 on every read (see
[Assume-v1-on-read](#assume-v1-on-read-unversioned-blobs)), so the declared
v1 shape is honestly "a legacy blob OR one already in the current shape".
Declare it as that union and narrow with a type guard:

```typescript
/** A genuine v1 blob: still carries `command`. */
type ScriptConfigV1 = Record<string, unknown> & { command: unknown };
type ScriptConfigStoredV1 = ScriptConfigV1 | z.input<typeof scriptConfigSchema>;

function isScriptConfigV1(data: ScriptConfigStoredV1): data is ScriptConfigV1 {
  return typeof data === "object" && data !== null && "command" in data;
}

const config = new Versioned({
  version: 2,
  schema: scriptConfigSchema,
  migrations: migrationChain<ScriptConfigStoredV1>().step({
    fromVersion: 1,
    toVersion: 2,
    description: "Remove command (moved to the execute collector)",
    migrate: (data) =>
      isScriptConfigV1(data) ? { timeout: readTimeout(data) } : data,
  }),
});
```

## API reference

### Parse stored data

```typescript
// Parse and migrate - returns just the data
const data = await versioned.parse(storedRecord);

// Safe parse - returns result object
const result = await versioned.safeParse(storedRecord);
if (result.success) {
  console.log(result.data);
} else {
  console.error(result.error);
}

// Parse and return full record (preserves metadata)
const record = await versioned.parseRecord(storedRecord);
console.log(record.version, record.data, record.migratedAt);
```

### Assume-v1-on-read (unversioned blobs)

Some configs are stored UNVERSIONED - the raw payload is nested inside a
larger JSON document with no `version` discriminator. Automation action /
trigger configs live this way inside the `automations.definition` blob, and
health-check **strategy** + **collector** configs live this way in
`healthCheckConfigurations.config` and `.collectors[].config`. For those,
wrap the raw value as `{ version: 1, data }`, run the migration chain, then
validate. Two helpers do exactly that:

```typescript
// Runtime / read path: migrate, then validate LENIENTLY (unknown keys are
// stripped). A stored config that picked up a now-removed key survives.
const running = await versioned.parseAssumingV1(rawData);

// Editor / validation path: migrate, then validate STRICTLY (unknown keys
// on a plain-object schema are REJECTED). Removed/renamed fields are
// migrated away first, so they don't error - but a genuine typo the
// migration does not account for still surfaces to the operator.
const edited = await versioned.parseStrictAssumingV1(rawData);
```

For a `version: 1` config with no migrations both are just a validate; for
a `version > 1` config they run the full chain first. This is how a removed
field is retired without a data migration: bump the config to the next
version and add a migration that drops the key. The script plugin's
`run_script` / `run_shell` actions did exactly this to retire their old
per-action `sandbox` key (which now lives globally) - see
[Extending automations](/checkstack/developer-guide/backend/automations/extending/).

Health-check strategy and collector configs use the same approach. Each
config declares its full v1 -> current migration chain, and both the
execution path (the queue executor: strategy config once before the
per-environment render loop, then each collector config before
render+execute) and the read path (`getConfiguration`) call
`parseAssumingV1` so a stored, genuinely-v1 blob is migrated, then
validated, before it is rendered or returned. Because the same config blob
is read on every tick, each reshaper migration is written to be
**IDEMPOTENT**: it guards on a legacy discriminator (a field the current
shape no longer has, e.g. `url`/`method` for HTTP or `command` for the
script execute collector) and passes already-current data through
untouched. Without that guard, re-running the chain on an already-migrated
blob could fabricate junk (e.g. shell-quoting a missing `command` into
`script: "undefined"`).

> [!IMPORTANT]
> A `version > 1` config that ships without a complete migration chain back
> to v1 makes `parseAssumingV1` fail at runtime. Two layers guard against
> this:
>
> 1. **Construction-time guard (fail-fast at boot).** Every `Versioned`
>    validates its own v1 -> `version` chain in its constructor. A
>    `version: 1` config with no migrations passes trivially; any
>    `version > 1` whose chain is incomplete or broken (a gap, or a step
>    that does not increment by exactly 1) **throws at construction**, which
>    runs at module import / plugin registration - so the platform fails
>    fast at boot instead of failing lazily on the first stale read. This
>    single guard covers every `Versioned` instance repo-wide, including
>    future plugin types.
> 2. **Contract tests (in this repository).** The structural check
>    `versioned.validateMigrationChainFromV1()` returns the first gap (or
>    `undefined` when the chain is complete); registry-driven contract tests
>    enumerate every registered automation config, every health-check
>    strategy + collector `config` / `result` / `aggregatedResult`, every
>    integration provider `config`, and the anomaly + notification
>    configs, failing CI if a chain is missing - zero per-config upkeep.

> [!NOTE]
> **Auth strategies are versioned like every other registry entry.** An
> `AuthStrategy` declares `config: new Versioned({ version, schema, migrations })`;
> the config service reads it through that `Versioned` (migrate, then validate)
> and the AI dry run's validator serves it through `configOf`. The `Versioned`
> constructor runs `assertMigrationChainFromV1`, so a strategy declaring
> `version > 1` with an incomplete or broken chain throws when its module is
> imported (boot), not on the first stale read. A registry-driven contract test
> (`core/auth-backend/src/migration-chain-contract.test.ts`) pins the guard's
> contract: it accepts a complete chain and bites on a deliberately-broken one.

### Wrap new data

```typescript
// Create a VersionedRecord
const record = versioned.create({ url: "...", method: "GET" });
// Result: { version: 2, data: { url: "...", method: "GET" } }

// Create with plugin context
const pluginRecord = versioned.createForPlugin(
  { url: "...", method: "GET" },
  "my-plugin"
);
// Result: { version: 2, data: {...}, pluginId: "my-plugin" }
```

### Utilities

```typescript
// Check if migration is needed
if (versioned.needsMigration(storedRecord)) {
  console.log("Data needs migration");
}

// Validate data without migration
const validated = versioned.validate(rawData);

// Safe validate
const result = versioned.safeValidate(rawData);
```

## Validate fresh input vs parse stored data

Always go through a `Versioned` method - never reach for the raw zod schema.
The method you pick encodes whether the data is FRESH (already current
version) or STORED (possibly an older shape that must be migrated first):

- **FRESH current-version input** (e.g. an RPC payload from a connection /
  config form the user just submitted): use `validate()` /
  `safeValidate()`. The data is already shaped for the current version, so
  there is nothing to migrate - just validate.
- **STORED data** (a blob loaded from the database / authored gitops YAML
  that may predate a `version` bump): use `parse()` / `parseRecord()` for a
  versioned envelope, or `parseAssumingV1()` / `parseStrictAssumingV1()` for
  an unversioned blob. These run the migration chain first, then validate,
  so an old-shape blob still applies.

```typescript
// FRESH: connection form input, already current version.
const result = provider.config.safeValidate(input);
if (!result.success) throw new ORPCError("BAD_REQUEST", { ... });

// STORED: authored gitops YAML that may use an OLD config shape.
// Migrate-then-validate-strict so old-shape YAML still applies while a
// genuine typo (unknown key no migration accounts for) is still rejected.
const config = await strategy.config.parseStrictAssumingV1(authoredConfig);
```

> [!CAUTION]
> Calling a parse method directly on a `Versioned`'s `.schema` member -
> `versioned.schema.parse(...)` / `.safeParse(...)` / `.parseAsync(...)` /
> `.strict()...` - **bypasses the migration chain** (for stored data) or the
> intention-revealing fresh-input path. In this repository an ESLint
> `no-restricted-syntax` rule bans it. Use the right method instead:
> `.parse()` / `.parseAssumingV1()` / `.parseStrictAssumingV1()` for STORED
> data, `.validate()` / `.safeValidate()` for FRESH current-version input.
> Only the `Versioned` implementation itself (`config-versioning.ts`) is
> exempt - it is the one place that legitimately calls `this.schema.parse`.
> Passing a `.schema` to a transport helper that needs the raw zod schema
> (e.g. `resolveSecretsBySchema({ schema })` for `secret()` field discovery)
> is fine: the ban only triggers on a parse/validate CALL made on `.schema`.

## Best practices

### 1. Never skip versions

Always increment version by 1:

```text
✅ Good
version: 1 -> 2 -> 3 -> 4

❌ Bad
version: 1 -> 3 -> 5
```

### 2. Provide sensible defaults

When adding required fields:

```typescript
migrate: (data) => ({
  ...data,
  newRequiredField: "default-value",
})
```

### 3. Say what a step changes

```typescript
// V2 -> V3: BREAKING: Changed timeout from seconds to milliseconds
migrationChain<ConfigV1>()
  .step(v1ToV2)
  .step({
    fromVersion: 2,
    toVersion: 3,
    description: "Convert timeout from seconds to milliseconds",
    migrate: (data) => ({ ...data, timeout: data.timeout * 1000 }),
  });
```

### 4. Test migrations

```typescript
import { describe, expect, test } from "bun:test";

describe("Config Migrations", () => {
  test("migrates V1 to V2", async () => {
    const v1: ConfigV1 = { url: "https://example.com", timeout: 5000 };

    expect(await httpCheckConfigV2.parseAssumingV1(v1)).toEqual({
      url: "https://example.com",
      timeout: 5000,
      method: "GET",
    });
  });

  test("migrates V1 to V4 through chain", async () => {
    const storedV1: VersionedRecord<ConfigV1> = {
      version: 1,
      data: { url: "https://example.com", timeout: 5 },
    };

    const migrated = await httpCheckConfig.parseRecord(storedV1);

    expect(migrated.version).toBe(4);
    expect(migrated.data.timeoutMs).toBe(5000);
    expect(migrated.originalVersion).toBe(1);
  });
});
```

### 5. Keep old schemas

Don't delete old schema definitions - you need them for type safety in migrations:

```typescript
// Keep all versions for reference
export const configV1 = z.object({ /* ... */ });
export const configV2 = z.object({ /* ... */ });
export const configV3 = z.object({ /* ... */ });
export const configV4 = z.object({ /* ... */ }); // Current

export type ConfigV1 = z.infer<typeof configV1>;
export type ConfigV2 = z.infer<typeof configV2>;
export type ConfigV3 = z.infer<typeof configV3>;
export type ConfigV4 = z.infer<typeof configV4>;
```

## Replicas of the older release read what you write

During a rolling update the older release reads the same rows. A record in a version it does not know fails there, and the caller may then skip the work or fall back to its defaults. For a record that the release you upgrade from reads while it runs checks or sends alerts, keep writing the version it knows and convert on read: see `storedStateThresholds` in `core/healthcheck-backend` and `storedAnomalySettings` in `core/anomaly-backend`.

This repository enforces the question: `scripts/stored-versions.test.ts` fails when a stored version goes above the previous minor release, or a migration rewrites stored JSON, without a note in `scripts/fixtures/stored-versions.json` on how older pods cope. After a minor release, move the `release` versions up and drop the old notes.

## A step is a pure function

A step may be `async`, but it must depend on its input only: no network, no database, no clock. It runs whenever an old value is read, on any pod and possibly many times, for an unversioned value on EVERY read. A step that can fail makes the config unreadable.

If a new field needs data from outside, add it as `.optional()` and fill it from a [job](/checkstack/developer-guide/backend/queue-system/) after the upgrade.

## Troubleshooting

### A migration does not run

Check that:
1. Migration `fromVersion` and `toVersion` are correct
2. Every step is chained onto `migrationChain<V1>()` passed as `migrations`
3. `version` matches the latest target version

### Type errors

Ensure:
1. The chain starts from the real version-1 shape (`migrationChain<V1>()`)
2. Each step returns what the next step reads
3. The last step returns `z.input` of the current schema

### Data loss

Always:
1. Test migrations with production data samples
2. Keep backups before upgrading
3. Validate migrated data

## Next steps

- [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/)
- [Health Check System](/checkstack/developer-guide/backend/healthchecks/data-management/)
- [Contributing Guide](/checkstack/developer-guide/getting-started/contributing/)
