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
- `update` is `"merge"` (the default: the patch is merged into the stored value) or `"replace"` (the input is the whole new value, for a setting that is one atomic object).
- `readScope` is `"global"` (the default) or `"type"`. Use `"type"` when the read rule is team-scopable and a team-scoped user must be able to read the value although only a global rule may write it (see [RLAC](/checkstack/developer-guide/backend/teams/)).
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

## Render the form from the definition

A section that is a plain form over one settings set needs no hand-written form. `SettingsForm` from `@checkstack/ui` renders the definition's schema with `DynamicForm` (labels and help come from `.describe()`, bounds from `.min()` and `.max()`) and saves the whole value:

```tsx
import { SettingsForm } from "@checkstack/ui";
import { retentionSettings } from "@checkstack/notification-common";

const { data } = client.getRetentionSettings.useQuery({}, { gcTime: 0 });
const save = client.setRetentionSettings.useMutation();

<SettingsForm
  settings={retentionSettings}
  value={data}
  onSave={(value) => save.mutate(value)}
  saving={save.isPending}
  saveLabel="Save retention"
/>;
```

Keep a custom UI when the page is not a plain form (a wizard, a test-connection flow, derived read-only panels).

## Read it from a handler

```ts
const { settings } = deps; // coreServices.settings
const current = await settings.get(findabilitySettings);
await settings.update({ def: findabilitySettings, patch: { enabled: true } });
await settings.reset(findabilitySettings);
```

`settings.get` never returns `undefined`: a row that was never saved reads as the `default`. When "never saved" is meaningful (an active-provider pointer, a host-derived default), read with `find`, which returns `undefined` when no row exists. `findRedacted` is the same for the secret-free view:

```ts
const stored = await settings.find(activeProviderSettings);
const provider = stored?.activePluginId ?? "memory";
```

An internal store (a definition without `access`) with `find` replaces a hand-written `ConfigService` pair for a fixed id. Keep the custom procedures when the write does more than store a value (the secrets backend config tests the chosen backend, the sandbox policy merges a layered override and relays it to satellites).

### What stays on ConfigService

Use `ConfigService` directly only for rows addressed by a DYNAMIC id: one row per authentication strategy (`<strategy>` and `<strategy>.meta`), per notification strategy and per user preference, per integration connection, and the per-backend config of the queue and cache plugins (`<pluginId>`). A fixed id is a settings definition.

## State and scale

A setting is a row in the plugin's config table, so every pod reads the same value. Keep any derived in-memory state behind `onChange` plus a re-read, never as the source of truth.

## Test it

Test the pure pieces: the service over an in-memory `ConfigService` (default on absent row, `find`, merge, bounds, redaction, reset), the generated handlers (`settings-router.test.ts`) and old-shape rows through `ConfigService` (see `settings-service.test.ts`, `config-service-compat.test.ts` and `scripts/settings-stored-rows.test.ts` in the repository). When you migrate a hand-written get/set pair, keep the config id and version and add a case to `scripts/settings-stored-rows.test.ts` that loads a row written by the old code.

## Next steps

- [ConfigService](/checkstack/developer-guide/backend/config-service/)
- [Secrets](/checkstack/developer-guide/backend/secrets/)
- [Registries and extension points](/checkstack/developer-guide/backend/registries/)
