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
    // Each tool needs a REQUIRED human title and a description for agents.
    get: {
      title: "Get findability settings",
      description: "Get the findability telemetry settings.",
    },
    update: {
      title: "Update findability settings",
      description: "Turn findability telemetry on or off. Only the fields you pass change.",
    },
  },
});
```

- `id` is the stored config id. `version` and `migrations` are the usual [Versioned](/checkstack/developer-guide/backend/versioned-configs/) chain: bump the version and add a migration whenever the stored shape changes, so existing rows keep loading.
- `access` is the manage rule. It guards the update procedure and the redacted read.
- Mark a credential with `secret()`, at any depth of the schema. It is encrypted at rest and never part of a read.
- `ai` is required when `access` is set (it becomes `meta.ai` on both procedures, so agents can find and use them).
- The update procedure changes only the fields it receives, at every depth; the rest of the stored value stays.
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
  env.registerSettings({
    definition: findabilitySettings,
    onChange: ({ value }) => findability.applySettings({ settings: value }),
  });
  // Register settings BEFORE the router: the host merges the settings
  // procedures into it, and a late call throws.
  env.registerInit({
    deps: { settings: coreServices.settings, rpc: coreServices.rpc },
    init: async ({ settings, rpc }) => {
      rpc.registerRouter({ router: createRouter(), contract: navigationContract });
    },
  });
},
```

`implementContract` and `registerRouter` omit the settings procedures from the shape your router must supply, so the router only implements the plugin's own procedures.

The host implements the procedures for you:

- **Reads** return the stored value with its secrets removed, at any depth. A row that was never saved returns the `default`; fields an older row lacks fall back to the default.
- **Updates** merge a partial patch into the current value, keep the stored secret where the patch leaves one blank or out, validate the whole result (bounds included) and store it. The clear sentinel (`SECRET_CLEAR_SENTINEL`, the form's "Clear" button) removes an optional secret. An array item that holds a secret keeps it when it has an `id` field or is unchanged; otherwise the update answers `BAD_REQUEST` and the form asks for the value again.
- `onChange` runs after a successful write with the full (unredacted) value. The host then emits the config-updated hook with the redacted value.

## Render the form from the definition

Every settings definition with a UI is rendered by `SettingsForm` from `@checkstack/ui`. It wraps `SchemaForm`, so the definition's schema decides everything: labels, help, sections, units, durations and enum labels come from the `field.*` builders and `defineForm` sections, and bounds come from the schema. It seeds the draft once from the loaded value, lists every problem above the save bar ("Fix 2 problems to save") instead of disabling Save, and offers Discard while there are unsaved changes:

```tsx
import { QueryBoundary, SettingsForm } from "@checkstack/ui";
import { retentionSettings } from "@checkstack/notification-common";

const stored = client.getRetentionSettings.useGatedQuery({}, { gcTime: 0 });
const save = client.setRetentionSettings.useMutation();

// The form opens only on the stored value: a failed read shows an error,
// never a form seeded with defaults that a save would write over the real values.
<QueryBoundary query={stored} resource="retention settings">
  {(value) => (
    <SettingsForm
      settings={retentionSettings}
      value={value}
      onSave={(next) => save.mutateAsync(next)}
      pending={save.isPending}
    />
  )}
</QueryBoundary>;
```

When the settings have a `secret()` field, the get and update procedures also return `storedSecretFields`, the names of the secrets that hold a value. Pass it on (`storedSecretFields={value.storedSecretFields}`): each stored secret is then shown as stored, with **Clear** to remove it. A saved secret leaves the form.

The form ends with one **Save changes** button, off until something changed. A settings page whose form is not built from a schema ends with `SettingsSaveBar`, which draws the same button and **Discard**:

```tsx
<SettingsSaveBar
  dirty={dirty}
  pending={save.isPending}
  onSave={() => save.mutate(draft)}
  onDiscard={reset}
/>
```

A single switch that stands alone applies at once instead.

Describe the fields in the schema in the `*-common` package, so the form, the AI assistant and the API docs read the same hints:

```ts
export const retentionSettingsSchema = z.object({
  enabled: field.boolean({ label: "Purge old notifications" }).default(false),
  retentionDays: field
    .duration({ label: "Keep for", storedAs: "d", integer: true, presets: ["7d", "30d", "90d"], min: "1d", max: "365d" })
    .default(30),
});
```

A plain number whose key names its unit (`timeoutMs`, `retentionDays`, `windowMinutes`) is still edited as a duration in that unit, but say so with `field.duration` so the presets and bounds are yours.

### Deep links to a field

A settings section field id (`fields: [{ id, label }]`) is the schema KEY of the field it points at (`retentionDays`, not `retention-days`). `SettingsForm` renders each field with the DOM id `field-<key>`, so `#field-retentionDays` scrolls to it. A field rendered by hand needs a literal `id="field-<id>"` anchor instead.

### Guards

In this repository, `bun run test:forms` checks this:

- `scripts/settings-forms.test.ts` fails when a `defineSettings` declaration in a `*-common` package is never rendered through `SettingsForm` or `SchemaForm`. There are no exemptions: an internal store that no page edits (an active-provider pointer, a sandbox default) is declared in the backend package that owns it, where no frontend can import it.
- The same file fails when a settings section field id names a `SettingsForm` schema key in kebab case (the deep link would not resolve).

In your own repository no guard checks it: keep a custom UI only around the form (a test-connection button, a derived read-only panel), never instead of it.

## Read it from a handler

```ts
const { settings } = deps; // coreServices.settings
const current = await settings.get(findabilitySettings);
await settings.update({ def: findabilitySettings, patch: { enabled: true } });
await settings.set({ def: findabilitySettings, value: nextValue });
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

`createTestPlugin` records what your plugin registered and gives it an in-memory settings store with the production behavior (defaults, merge, bounds, secrets):

```ts
import { coreServices } from "@checkstack/backend-api";
import { createTestPlugin } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin });
await t.init();
expect(t.settings.map((entry) => entry.definition.id)).toContain("findability-settings");

const settings = t.services.get(coreServices.settings);
await settings.update({ def: findabilitySettings, patch: { enabled: true } });
expect(await settings.get(findabilitySettings)).toMatchObject({ enabled: true });
```

When you change the stored shape, add a real old value to the migration chain (`migrationChain<V1>({ examples: [...] })`) and parse it in a test. In this repository, `scripts/settings-stored-rows.test.ts` loads rows an older release wrote.

## Next steps

- [Stored configs with ConfigService](/checkstack/developer-guide/backend/config-service/)
- [Secrets](/checkstack/developer-guide/backend/secrets/)
- [Registries and extension points](/checkstack/developer-guide/backend/registries/)
