---
title: "Plugin settings (defineSettings)"
description: "Declare a plugin's settings once with defineSettings: the stored shape, the get and update procedures and their AI descriptions come from one definition."
---

A plugin setting is one stored object with a get and an update procedure. `defineSettings` in the plugin's `*-common` package declares all of it once: the stored shape, the version and its migrations, the default, the access rule and the AI descriptions. The backend implements it with one call, so there is no handwritten get/set handler pair to drift.

## Declare the setting

```ts
// plugin-common/src/findability-settings.ts
import { defineSettings } from "@checkstack/common";

export const findabilitySettings = defineSettings({
  id: "findability-settings", // the PERSISTED config id, never change it
  version: 1,
  schema: FindabilitySettingsSchema,
  default: DEFAULT_FINDABILITY_SETTINGS,
  access: navigationAccess.findability,
  names: { get: "getFindabilitySettings", update: "setFindabilitySettings" },
  ai: {
    get: "Get the findability telemetry settings.",
    update: "Turn findability telemetry on or off. Only the fields you pass change.",
  },
});
```

- `id` is the stored config id. `version` and `migrations` are the usual [Versioned](/checkstack/developer-guide/backend/versioned-configs/) chain: bump the version and add a migration whenever the stored shape changes, so existing rows keep loading.
- `access` is the manage rule. It guards the update procedure and the redacted read.
- `ai` is required when `access` is set (it becomes `meta.ai` on both procedures, so agents can find and use them).
- `names` sets the procedure names. The default is `get<Id>Settings` and `update<Id>Settings`.
- A definition without `access` is an internal store: it emits no procedures and is only read and written through `coreServices.settings`.

Spread the emitted procedures into the plugin contract:

```ts
export const navigationContract = {
  ...findabilitySettings.procedures,
  // other procedures
};
```

## Implement it in the backend

```ts
// plugin-backend/src/index.ts
register(env) {
  env.registerSettings(findabilitySettings, {
    onChange: ({ value }) => findability.applySettings({ settings: value }),
  });
  // Register settings BEFORE the router: the host merges the settings
  // procedures into it, and a late call throws.
  env.registerInit({
    deps: { settings: coreServices.settings, rpc: coreServices.rpc },
    init: async ({ settings, rpc }) => {
      rpc.registerRouter(createRouter(), navigationContract);
    },
  });
},
```

`implementContract` and `registerRouter` omit the settings procedures from the shape your router must supply, so the router only implements the plugin's own procedures.

The host implements the procedures for you:

- **Reads** return the stored value with secrets removed. A row that was never saved returns the `default`; fields an older row lacks fall back to the default.
- **Updates** merge a partial patch into the current value, validate the whole result (bounds included) and store it. A blank or absent secret keeps the stored one.
- `onChange` runs after a successful write with the full (unredacted) value. The host then emits the config-updated hook with the redacted value.

## Read it from a handler

```ts
const { settings } = deps; // coreServices.settings
const current = await settings.get(findabilitySettings);
await settings.update({ def: findabilitySettings, patch: { enabled: true } });
await settings.reset(findabilitySettings);
```

`settings.get` never returns `undefined`. A setting where "never configured" is meaningful (for example an active-provider pointer) is not a `defineSettings`: store it with a `Versioned` constant and `ConfigService`:

```ts
const activeProvider = new Versioned({ version: 1, schema: ActiveProviderSchema });
const stored = await config.get({ id: "active", config: activeProvider });
```

## State and scale

A setting is a row in the plugin's config table, so every pod reads the same value. Keep any derived in-memory state behind `onChange` plus a re-read, never as the source of truth.

## Test it

Test the pure pieces: the service over an in-memory `ConfigService` (default on absent row, merge, bounds, redaction, reset) and old-shape rows through `ConfigService` (see `settings-service.test.ts` and `config-service-compat.test.ts` in the repository).

## Next steps

- [ConfigService](/checkstack/developer-guide/backend/config-service/)
- [Secrets](/checkstack/developer-guide/backend/secrets/)
- [Registries and extension points](/checkstack/developer-guide/backend/registries/)
