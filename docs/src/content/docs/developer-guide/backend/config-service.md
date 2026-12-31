---
title: "Stored configs with ConfigService"
description: "Store config rows whose ids you do not know in advance (per strategy, user or connection), with encrypted secrets, versions and migrations."
---

`ConfigService` stores one versioned config per id, encrypts its secrets and migrates old rows when they are read. Use it only for rows with an id you do not know in advance: one config per strategy, per user or per connection.

| You store | Use |
| --- | --- |
| Your plugin's own settings, toggles or an "active provider" choice | [`defineSettings`](/checkstack/developer-guide/backend/settings/) |
| One config per strategy, per user or per connection | `ConfigService` (this page) |
| Things people create, list and search (checks, pages, tickets) | [Your own tables](/checkstack/developer-guide/backend/drizzle-schema/) |
| A credential inside one of your own tables | [The extraction channel](/checkstack/developer-guide/backend/secrets/#config-secret-extraction-channel-secret-id-), never a plain column |

## Declare and store a config

Every call names the row by `id` and passes the `Versioned` that owns its schema, version and migrations:

```ts
import { coreServices } from "@checkstack/backend-api";
import { Versioned, secret } from "@checkstack/common";
import { z } from "zod";

const githubConfig = new Versioned({
  version: 1,
  schema: z.object({
    clientId: z.string().max(200).describe("OAuth client id"),
    clientSecret: secret().max(1024).describe("OAuth client secret"),
  }),
});

env.registerInit({
  deps: { config: coreServices.config },
  init: async ({ config }) => {
    await config.set({
      id: "github",
      config: githubConfig,
      data: { clientId: "abc123", clientSecret: "s3cret" },
    });
    const stored = await config.get({ id: "github", config: githubConfig });
    const forBrowser = await config.getRedacted({ id: "github", config: githubConfig });
    // forBrowser is { clientId: "abc123" }
  },
});
```

The ids are scoped to your plugin, and they are persisted: a row is found by its id, so an id that shipped never changes.

## API

```ts
interface ConfigService {
  get<T>(args: { id: string; config: Versioned<T> }): Promise<T | undefined>;
  getRedacted<T>(args: { id: string; config: Versioned<T> }): Promise<Partial<T> | undefined>;
  /** Many rows of one shape in ONE database read; an id without a row is absent. */
  getMany<T>(args: {
    entries: ReadonlyArray<{ id: string; config: Versioned<T> }>;
    onUnreadable?: (row: { id: string; error: unknown }) => void;
  }): Promise<Map<string, T>>;
  set<T>(args: {
    id: string;
    config: Versioned<T>;
    data: T;
    complete?: boolean;
  }): Promise<void>;
  delete(args: { id: string }): Promise<void>;
  /** The config ids of your plugin. */
  list(): Promise<string[]>;
}
```

## Read a whole list at once

A page that needs the same kind of row for every item of a list (one per channel, per person) must not call `get` once per item: that is one database query per item. `getMany` reads all the rows in one query and answers exactly what `get` answers for each of them (migrated, decrypted, validated):

```ts
const stored = await config.getMany({
  entries: strategies.map((strategy) => ({ id: `strategy.${strategy.id}.meta`, config: metaConfig })),
});
const enabled = strategies.filter((strategy) => stored.get(`strategy.${strategy.id}.meta`)?.enabled);
```

One row that cannot be read (a value that no longer decrypts or validates) fails the whole call. Pass `onUnreadable` when the other rows are still useful: the broken row is reported there and left out of the result. Tell the reader about it, because an unreadable row is not the same as a missing one.

## Secrets

Mark every credential with `secret()`. It may sit anywhere in the schema: in a nested object, an array item, a record value or a union branch, also behind `.optional()` or `.default()`.

- `set` encrypts it in place, and the row never holds the plaintext.
- `get` returns the plaintext. If a value cannot be decrypted (a wrong key, a tampered row), the whole read throws a `DecryptionError`; ciphertext is never returned as if it were the secret.
- `getRedacted` removes it, so the result is safe for a browser, an API client or an AI tool. The value of a secret record entry or array item becomes `""`, because its key or position is needed to save it again. It decrypts first, so it throws the same `DecryptionError`.

### Saving a form that leaves secrets blank

A form only ever sees the redacted config. `set` therefore keeps the stored secret where the field is blank or missing:

```ts
import { SECRET_CLEAR_SENTINEL } from "@checkstack/common";

await config.set({
  id: "github",
  config: githubConfig,
  data: { clientId: "new-id", clientSecret: "" }, // keeps "s3cret"
});

// To remove an optional secret, send the clear sentinel (the form's "Clear" button does):
await config.set({
  id: "github",
  config: optionalSecretConfig,
  data: { clientId: "new-id", clientSecret: SECRET_CLEAR_SENTINEL },
});
```

A secret is only kept for the exact entry it belongs to. An array item is recognized by its `id` field, or by being unchanged. When you edit an item without an `id`, or switch a union to another branch, `set` throws a `SecretReentryError` (`BAD_REQUEST`) that names the field, and the form asks for the value again.

> [!TIP]
> Give array items that hold a secret an `id` field (a UUID). People can then edit and reorder them without entering their secrets again.

### Validate before you store

`set` does not validate. When you validate a merged value yourself, for example to answer with every problem at once, merge first and then store it as complete:

```ts
import { mergeConfigSecrets } from "@checkstack/backend-api";

const stored = await config.get({ id: "github", config: githubConfig });
const data = githubConfig.validateUpdate({
  data: mergeConfigSecrets({ schema: githubConfig.schema, incoming: input, stored }),
  stored,
});
await config.set({ id: "github", config: githubConfig, data, complete: true });
```

With `complete: true` nothing is taken from the stored row: a secret that is missing from `data` is removed.

### Show which secrets are stored

An edit form has to know which secrets are stored, because the redacted config cannot tell a kept secret from one that was never set. `readConfigView` returns both, and `DynamicForm` takes the list as `keepExistingSecretFields`:

```ts
import { readConfigView } from "@checkstack/backend-api";

const { config: values, storedSecretFields } = await readConfigView({
  configService,
  id: "github",
  config: githubConfig,
});
// storedSecretFields: ["clientSecret"], or dotted paths such as "auth.password" and "hooks.0.token"
```

### Do not hide a secret in an open object

A schema such as `z.record(z.string(), z.unknown())` tells nobody what is inside, so a secret in it is stored in the clear and returned. When you store another plugin's config inside your own, put that plugin's schema into yours: `z.union([z.record(z.string(), z.unknown()), theirSchema])`.

## Versions and migrations

The `Versioned` carries the migrations (see [Versioned configs](/checkstack/developer-guide/backend/versioned-configs/)). A row at an older version is migrated each time it is read, and it keeps its version until somebody saves it. Pods of the previous release can so keep reading it while an upgrade is rolled out. A migration must therefore be a pure function: give it an id or a date and every read returns another one.

A value that was stored in the clear, for example before its field became a `secret()`, is encrypted ten minutes after a read, when a rolling upgrade is over. If your plugin knows all its configs, read them once at the start, so a rarely used one does not stay in the clear:

```ts
import { healStoredConfigs, runUpgradeStep } from "@checkstack/backend-api";

afterPluginsReady: async ({ config, advisoryLock, logger }) => {
  await runUpgradeStep({
    name: "Encrypting the stored strategy settings",
    logger,
    run: () =>
      healStoredConfigs({
        owner: pluginMetadata.pluginId,
        configService: config,
        configs: strategies.list().map(({ id, config }) => ({ id, config })),
        advisoryLock,
        logger,
      }),
  });
},
```

## Tightened limits and stored configs

A new release may tighten a limit (`.max`, `.min`, a format). Limits apply to new values. A stored value keeps working and can be saved again unchanged, so nobody has to edit a setting because of an upgrade:

- When every problem of a stored row is a limit, `get` returns the stored value, fills the other defaults and logs the config and the fields at debug level.
- Any other problem (a wrong type, a missing required field) throws.
- A save judges the edit only. `Versioned.validateUpdate({ data, stored })` accepts a field that still holds its stored value, also when a list item moved, and rejects a new value above the limit. Forms apply the same rule when you pass them the saved config (`prepareConfigSubmit({ schema, value, stored })`).
- A plugin that validates a config right before it uses it (a client, a connection) calls `Versioned.validateStored({ data })`, never `validate`. `HealthCheckStrategyBase` does this for you.
- `getRedacted` does not validate.

Code that reads a stored config without `ConfigService` uses `Versioned.parseStoredAssumingV1` for the same behavior:

```ts
const config = await strategy.config.parseStoredAssumingV1({
  rawData: row.config,
  onBoundViolation: ({ paths }) =>
    logger.debug(`Config ${row.id} is above a newer limit at: ${paths.join(", ")}.`),
});
```

## Move a config table to ConfigService

All plugin migrations run before any `init`, so a `DROP TABLE` in the same release deletes the rows before your code can copy them. Do it in two releases:

1. Copy the rows in `afterPluginsReady`, under a lock, and only where the target does not exist yet:

```ts
await advisoryLock.withXactLock({
  key: "acme:move-provider-configs",
  fn: async () => {
    const existing = new Set(await config.list());
    for (const row of await database.select().from(legacyProviderConfigs)) {
      if (existing.has(row.id)) continue;
      await config.set({ id: row.id, config: providerConfig, data: row.config });
    }
  },
});
```

2. Drop the old table in a later release, when every install has run the copy.

## Test it

`createTestPlugin` gives your plugin an in-memory config store with the same secret behavior as production (nothing is encrypted):

```ts
import { createMemoryConfig } from "@checkstack/test-utils-backend";

const config = createMemoryConfig();
await config.set({ id: "github", config: githubConfig, data: { clientId: "a", clientSecret: "s" } });
await config.set({ id: "github", config: githubConfig, data: { clientId: "b", clientSecret: "" } });
expect(await config.get({ id: "github", config: githubConfig })).toEqual({ clientId: "b", clientSecret: "s" });
expect(await config.getRedacted({ id: "github", config: githubConfig })).toEqual({ clientId: "b" });
```

See [Backend test utilities](/checkstack/developer-guide/testing/backend-utilities/).

## Next steps

- [Plugin settings (defineSettings)](/checkstack/developer-guide/backend/settings/)
- [Versioned configs](/checkstack/developer-guide/backend/versioned-configs/)
- [Secrets platform](/checkstack/developer-guide/backend/secrets/)
