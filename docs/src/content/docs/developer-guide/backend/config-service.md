---
title: "Plugin Configuration Storage"
description: "When to use ConfigService for plugin-level settings versus custom Drizzle schemas for user data and entities."
---

## Overview

Plugins need to store two types of data:
1. **Plugin-level configuration** - Settings that control how the plugin behaves
2. **User data/entities** - Content created and managed by users

This guide explains when to use ConfigService (for config) vs custom Drizzle schemas (for data).

## Quick Decision Tree

```text
Is this data used to configure/control plugin behavior?
  ├─ YES → Use ConfigService
  │   Examples: Active queue provider, enabled auth strategies, plugin settings
  │
  └─ NO → Is this user-created content?
      └─ YES → Use custom Drizzle schema
          Examples: Health check instances, catalog systems, user-created items
```

## ConfigService: For Plugin Configuration

### What is ConfigService?

`ConfigService` provides centralized, type-safe storage for **plugin-level configuration** with automatic secret encryption and schema migration support.

### When to Use ConfigService

Use ConfigService when storing:
- ✅ Plugin behavior settings (e.g., which queue provider to use)
- ✅ Strategy/provider selections (e.g., active auth strategies)
- ✅ Plugin-level toggles and preferences
- ✅ **Especially**: Any config containing secrets (API keys, tokens, passwords)

**Key indicator:** The data controls **how the plugin operates**, not what content it manages.

### Example: active queue provider

Every call names the stored config by `id` and passes the `Versioned` that owns its schema, version and migrations:

```typescript
import { coreServices } from "@checkstack/backend-api";
import { Versioned, migrationChain } from "@checkstack/common";
import { z } from "zod";

const activeQueueConfig = new Versioned({
  version: 1,
  schema: z.object({
    pluginId: z.string().max(100).describe("Queue backend id, for example memory or bullmq"),
    config: z.record(z.string(), z.unknown()),
  }),
});

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { config: coreServices.config, queueManager: coreServices.queueManager },
      init: async ({ config, queueManager }) => {
        const active = await config.get({ id: "active", config: activeQueueConfig });
        if (active) {
          await queueManager.setActiveBackend({
            pluginId: active.pluginId,
            config: active.config,
          });
        }
      },
    });
  },
});
```

For a settings object with a FIXED id (a default, get/update procedures, an active-provider pointer, an internal store) use [`defineSettings`](/checkstack/developer-guide/backend/settings/) and `coreServices.settings` (`get`, `find`, `update`, `set`) instead of calling `ConfigService` by hand. Raw `ConfigService` is for rows addressed by a dynamic id: one row per strategy, per user or per connection.

### ConfigService API

Every method takes one object. `config` is a `Versioned` (schema, version, migrations):

```typescript
interface ConfigService {
  get<T>(args: { id: string; config: Versioned<T> }): Promise<T | undefined>;
  getRedacted<T>(args: { id: string; config: Versioned<T> }): Promise<Redacted<T> | undefined>;
  set<T>(args: { id: string; config: Versioned<T>; data: T }): Promise<void>;
  delete(args: { id: string }): Promise<void>;
  list(): Promise<Array<{ configId: string; updatedAt: Date }>>;
}
```

```typescript
const strategy = await config.get({ id: "github", config: githubStrategyConfig });
const redacted = await config.getRedacted({ id: "github", config: githubStrategyConfig });
// redacted.clientSecret is absent
await config.set({
  id: "github",
  config: githubStrategyConfig,
  data: { clientId: "abc123", clientSecret: "secret", enabled: true }, // encrypted in place
});
await config.delete({ id: "github" });
```

### Secret handling

`ConfigService` encrypts and decrypts every field marked with `secret()`:

```typescript
import { secret } from "@checkstack/common";

const githubStrategyConfig = new Versioned({
  version: 1,
  schema: z.object({
    clientId: z.string().max(200).describe("OAuth client id"),
    clientSecret: secret().describe("OAuth client secret"),
    enabled: z.boolean().describe("Whether the strategy is on"),
  }),
});
```

- `set` stores the secret encrypted in the config row.
- `get` returns the plaintext.
- `getRedacted` drops the secret keys (safe for the frontend).

> [!IMPORTANT]
> If a secret field cannot be decrypted (wrong or missing key after rotation, or tampered ciphertext), `get()` fails closed: it throws a typed `DecryptionError` and logs the failure with the config key and plugin id (never the secret or ciphertext). It does NOT silently return the ciphertext in place of the plaintext. See [Setting up secret encryption](/checkstack/user-guide/reference/secret-encryption/) for key rotation and the re-encrypt command.

### Schema versioning

The `Versioned` carries the migrations (see [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/)). A row stored at an older version is migrated each time it is read, and the row keeps its version until somebody saves it. Pods of the previous release can so keep reading it while an upgrade is rolled out. A migration must therefore be a pure function:

```typescript
const githubStrategyConfig = new Versioned({
  version: 2,
  schema: schemaV2,
  migrations: migrationChain<V1>().step({
    fromVersion: 1,
    toVersion: 2,
    description: "add newField",
    migrate: (data) => ({ ...data, newField: "default" }),
  }),
});
```

### Tightened bounds and stored configs

Releases tighten config bounds (`.max`, `.min`, ranges, string formats). A config stored by an older release can exceed a new bound, and a hard `schema.parse` on read would then throw after an upgrade, for example an LDAP strategy that fails to load and locks users out. A bound therefore applies to **new values**. A stored value keeps loading and working, and can be saved again unchanged, so nobody has to edit a setting because of an upgrade:

- `config.get` validates the stored row with `parseStoredConfig` (exported from `@checkstack/backend-api`). When EVERY issue is a bound-type issue (`too_big`, `too_small`, a string format or regex), the stored value is returned as stored, defaults and transforms still apply to the rest of the config, and the field paths are logged at debug level.
- Any other issue (wrong type, missing required field, unknown enum value, a failed cross-field refinement) still throws exactly as before.
- A save judges the edit only. `parseConfigUpdate` (or `Versioned.validateUpdate({ data, stored })`) accepts a field that still holds its stored value, also when a list item moved, and rejects a NEW value above the bound with just that field's issue. Forms apply the same rule when you pass them the saved config (`prepareConfigSubmit({ schema, value, stored })`).
- A plugin that validates a config right before it uses it (a client, a connection) calls `Versioned.validateStored({ data })`, never `validate`: failing there would break what the read just tolerated. `HealthCheckStrategyBase` does this for you.
- `getRedacted` does not validate and is unaffected.

Code that reads a stored config WITHOUT `ConfigService` (for example the health-check run executor, which keeps a strategy config in its own table) uses the same helper through `Versioned.parseStoredAssumingV1`:

```ts
const config = await strategy.config.parseStoredAssumingV1({
  rawData: row.config,
  onBoundViolation: ({ paths }) =>
    logger.debug(`Config ${row.id} is above a newer limit at: ${paths.join(", ")}.`),
});
```

If no stand-in value exists for a violating field (a failed string format on a required field), the stored value is returned unchanged and defaults around that field are not applied until the config is saved.

## Custom Drizzle Schemas: For User Data

### When to Use Custom Schemas

Use custom Drizzle schemas when storing:
- ✅ User-created entities (health checks, catalog systems, etc.)
- ✅ User content (incidents, maintenance windows, etc.)
- ✅ Relational data with foreign keys
- ✅ Data that users CRUD via the UI
- ✅ Historical data (health check runs, audit logs)

**Key indicator:** The data is **content managed by users**, not settings that control the plugin.

### Example: Health Check Instances

```typescript
// src/schema.ts
export const healthCheckConfigurations = pgTable("health_check_configurations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  strategyId: text("strategy_id").notNull(), // "http", "ping", etc.
  config: jsonb("config").notNull(),
  intervalSeconds: integer("interval_seconds").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// These are USER-CREATED health check instances
// Examples: "Check example.com homepage", "Ping database server"
// NOT plugin configuration
```

### Why Not ConfigService for Entities?

ConfigService is optimized for:
- Plugin-level settings (one active config per plugin)
- Automatic secret encryption
- Schema migrations

But entities need:
- Many instances per plugin (hundreds of health checks)
- Complex foreign key relationships
- Efficient querying and pagination
- User-friendly CRUD operations

**Custom schemas are the right choice for user data.**

## Comparison Table

| Aspect | ConfigService | Custom Drizzle Schema |
|--------|---------------|----------------------|
| **Purpose** | Plugin behavior settings | User-created content |
| **Scope** | Plugin-level | User-level |
| **Cardinality** | One or few per plugin | Many instances |
| **Secrets** | Automatic encryption | Manual if needed |
| **Migrations** | Built-in versioning | Drizzle migrations |
| **Queries** | Simple get/set by ID | Complex SQL queries |
| **UI** | Settings pages | CRUD interfaces |
| **Examples** | Queue provider, auth strategies | Health checks, systems, users |

## Real-World Examples

### ✅ ConfigService Examples

**Auth Backend** - Strategy configurations:
```typescript
// Stores: "Which auth strategies are enabled?"
await config.set({
  id: "github",
  config: githubStrategyConfig,
  data: { clientId: "...", clientSecret: "...", enabled: true }, // secret() fields are encrypted
});
```

**Queue Backend** - Active provider:
```typescript
// Stores: "Which queue provider is active?"
await config.set({
  id: "active",
  config: activeQueueConfig,
  data: { pluginId: "bullmq", config: { redis: { host: "localhost" } } },
});
```

**Auth Backend** - Platform registration settings (a `defineSettings` store, read through `coreServices.settings`):
```typescript
// Controls whether new user registration is allowed platform-wide.
const registrationSettings = defineSettings({
  id: "platform.registration",
  version: 1,
  schema: z.object({
    allowRegistration: z.boolean().default(true).describe(
      "When enabled, new users can create accounts. When disabled, only existing users can sign in.",
    ),
  }),
  default: { allowRegistration: true },
});
await settings.update({ def: registrationSettings, patch: { allowRegistration: false } });
```

### ✅ Custom Schema Examples

**Health Check Backend** - Check instances:
```typescript
// Many user-created health checks
export const healthCheckConfigurations = pgTable(/* ... */);
// Examples: "API health", "DB ping", "Homepage check"
```

**Catalog Backend** - Systems and groups:
```typescript
// User-managed catalog entities
export const systems = pgTable(/* ... */);
export const groups = pgTable(/* ... */);
```

## Migration Guide

If you're currently using custom tables for plugin config, migrate to ConfigService:

### Before (Custom Table):
```typescript
// ❌ Old: Custom table for plugin config
export const authStrategy = pgTable("auth_strategy", {
  id: text("id").primaryKey(),
  enabled: boolean("enabled"),
  config: jsonb("config"),
});

// Manual encryption/decryption required
```

### After (ConfigService):
```typescript
// ✅ New: Use ConfigService
await config.set({
  id: "github",
  config: githubStrategyConfig,
  data: { clientId: "...", clientSecret: "...", enabled: true }, // secret() fields are encrypted
});

// Drop old table in migration
DROP TABLE IF EXISTS "auth_strategy";
```

## Best Practices

### 1. Use ConfigService for Plugin Settings
```typescript
// ✅ Good: Plugin behavior config
await config.set({ id: "active-theme", config: themeConfig, data: { theme: "dark" } });
```

### 2. Use Custom Schema for User Content
```typescript
// ✅ Good: User-created entities
await db.insert(healthChecks).values({
  name: "API Health Check",
  url: "https://api.example.com",
});
```

### 3. Mark Secrets in Schemas
```typescript
import { secret } from "@checkstack/common";

// ✅ Good: Explicit secret marking
const schema = z.object({
  apiKey: secret().describe("API key"),
  apiUrl: z.url().max(500).describe("API base URL"),
});
```

### 4. Don't Store Secrets in Custom Schemas
```typescript
// ❌ Bad: Storing secrets without encryption
export const integrations = pgTable("integrations", {
  apiKey: text("api_key"), // Not encrypted!
});

// ✅ Good: Use ConfigService for secrets
const slackConfig = new Versioned({
  version: 1,
  schema: z.object({ webhookUrl: secret().describe("Webhook URL") }),
});
await config.set({
  id: "slack-integration",
  config: slackConfig,
  data: { webhookUrl: "https://..." }, // Auto-encrypted
});
```

## Next Steps

- [Plugin settings (defineSettings)](/checkstack/developer-guide/backend/settings/)
- [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/)
- [Versioned Configurations](/checkstack/developer-guide/backend/versioned-configs/)
- [Extension Points](/checkstack/developer-guide/frontend/extension-points/)
