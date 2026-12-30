---
title: "Forms and fields"
description: "Declare a config form once with field.* and defineForm, render it with SchemaForm, and extend it with field renderers, options lists and resource pickers."
---

Every config form in Checkstack (strategies, collectors, automation actions, providers, telemetry sources, settings) is declared ONCE as a zod schema in a `*-common` or backend package. The same schema validates on the server, is served to the browser and to AI agents as JSON Schema, and is rendered by the shared `SchemaForm`. You describe what a field means with `field.*` (a label, a unit, the resource it points at); the form decides how to draw it. This page shows the whole chain with runnable examples.

## Declare fields with `field.*`

`field` (from `@checkstack/common`) returns plain zod schemas with form hints attached. A schema built from `field.*` still parses exactly like the zod schema underneath, so stored data does not change.

```ts
import { z } from "zod";
import { defineForm, field } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";

export const httpProbeSchema = z.object({
  url: field.text({
    label: "URL",
    format: "url",
    placeholder: "https://example.com/health",
    section: "request",
  }),
  method: field.enum(["GET", "HEAD", "POST"], {
    label: "Method",
    labels: { GET: "GET", HEAD: "HEAD", POST: { label: "POST", description: "Sends the body below." } },
    style: "segmented",
    section: "request",
  }),
  timeoutMs: field.duration({
    label: "Timeout",
    storedAs: "ms",
    presets: ["5s", "10s", "30s"],
    min: "1s",
    max: "2m",
    section: "request",
  }).default(10_000),
  headers: field.keyValue({ label: "Headers", keyLabel: "Header", valueLabel: "Value", advanced: true }),
  apiToken: field.secret({ label: "API token", allowReference: true, section: "auth" }).optional(),
  systemId: field.resource({ type: catalogResourceTypes.system, action: "read", label: "System" }),
});
```

| Builder | Stored as | Renders as |
| --- | --- | --- |
| `field.text({ format?, minLength?, maxLength? })` | `string` | Input; `url` / `email` / `regex` checked when you leave the field |
| `field.textarea()` | `string` | Multi-line input |
| `field.number({ unit?, min?, max?, integer? })` | `number` | Number input with a unit suffix |
| `field.percent()` | `number` (0 to 100) | Number input with `%` |
| `field.boolean()` | `boolean` | Switch |
| `field.color()` | `string` | Color picker |
| `field.duration({ storedAs, presets?, min?, max? })` | `number` in `storedAs` units, or `{ unit: amount }` | `DurationInput`: presets plus a custom number and unit |
| `field.enum(values, { labels, style? })` | one of `values` | Select, segmented control or cards, always with labels |
| `field.secret({ id?, allowReference? })` | `string` | Write-only input: keep, replace or clear on edit |
| `field.code({ languages, testable? })` | `string` | Code editor |
| `field.keyValue({ keyLabel?, valueLabel? })` | `Record<string, string>` | Key-value editor |
| `field.resource({ type, action, multiple? })` | id, or ids with `multiple` | Caller-scoped `ResourcePicker` |
| `field.options(ref, { dependsOn?, searchable? })` | `string` | Options list contributed by a frontend |
| `field.custom(kind, { options? })` | the kind's value | A renderer contributed for the kind |
| `field.ui(schema, ui)` | unchanged | Adds the standard hints to any zod schema |

Every builder takes the standard hints: `label`, `description`, `help` (`{ summary, details?, example? }`), `placeholder`, `example`, `section`, `advanced`, `order`, `hiddenWhen` and `width`.

> [!IMPORTANT]
> `field.duration` never migrates data. Set `storedAs` to the unit the field already stores (`"ms"`, `"s"`, `"min"`, `"h"`, `"d"`, or `"object"` for the single-unit `{ minutes: 5 }` shape) and the input converts on the way in and out. Bounds use readable literals (`"30s"`, `"24h"`), and their error names the limits: "Enter a time from 1 second to 24 hours."

## Group fields with `defineForm`

`defineForm` adds sections (in order) and an optional one-line summary to a zod object. A field that names an undeclared section throws when the module loads, so a typo cannot silently land in the first section.

```ts
export const httpProbeForm = defineForm(httpProbeSchema, {
  sections: [
    { id: "request", title: "Request" },
    { id: "auth", title: "Authentication", description: "How Checkstack signs in." },
  ],
  summary: (value) => `${value.method} ${value.url}`,
});

// Served to the browser and to agents, with every hint.
const jsonSchema = httpProbeForm.toJsonSchema();
```

Fields with `advanced: true` go under **More options**. The form lists the advanced fields you changed in the collapsed header, and opens the group by itself when a field inside it has an error.

## Render with `SchemaForm`

`SchemaForm` (from `@checkstack/ui`) renders a `FormDefinition` with the platform's validation behavior:

- **Error summary on submit.** Saving an invalid form shows a summary that links to each field and names the place inside a list ("Step 2, URL: enter a full URL").
- **Errors after the first submit, then live.** Nothing is red in a form you just opened; after the first submit every empty or wrong field says what it needs, and the message follows your typing.
- **A field you changed and left.** A wrong value is flagged when you leave the field.
- **Sticky save bar** with the form summary, an "Unsaved changes" note and Discard while the form is dirty, and Save (`saveBar="static"` for dialogs).
- **Submit from outside the form.** In a dialog whose buttons sit in the footer, pass `saveBar="none"` and a `formId`, and give the footer button `type="submit" form={formId}`. The button runs the form's validation, and Enter in a single-line field submits.
- **Low-power friendly.** The form uses no blur and no infinite animation, so it needs no `isLowPower` fallback; controls inside it follow `usePerformance()`.

```tsx
import { useState } from "react";
import { SchemaForm } from "@checkstack/ui";
import { httpProbeForm } from "@acme/my-plugin-common";

export function ProbeSettings({ initial, onSave }: ProbeSettingsProps) {
  const [value, setValue] = useState<Record<string, unknown>>(initial);
  return (
    <SchemaForm
      form={httpProbeForm}
      value={value}
      onValueChange={setValue}
      initialValue={initial}
      onDiscard={() => setValue(initial)}
      onSubmit={async (parsed) => onSave(parsed)}
      keepExistingSecretFields={["apiToken"]}
    />
  );
}
```

`onSubmit` receives the zod OUTPUT of the schema (defaults applied). Pass `serverErrors` (a field-path to message map) to show errors the backend returned, and `keepExistingSecretFields` on edit so a stored secret left blank is kept. `SchemaForm` also accepts the editor props of `DynamicForm` (template properties, script helpers, secret names). `DynamicForm` keeps working for raw JSON Schema; it shares the same field rendering.

## Pick resources with `field.resource`

A field that holds the id of a system, health check, incident, maintenance, dependency or stream is a `field.resource`. The `type` is the branded `ResourceType` from the owner's `*-common` (`fooResource.type`), so a wrong type does not compile. The picker calls `auth.pickResources` as the signed-in user:

- it searches on the server and pages with **Show more**;
- it offers only what the caller may `read` or `manage` (`action`), through the caller's global rules or team grants;
- an existing selection the caller can no longer see stays visible as "No longer accessible" instead of disappearing.

In a templating form (the automation editor) the field offers **Pick** or **Template**, so `{{ trigger.payload.systemId }}` still works.

```ts
import { field } from "@checkstack/common";
import { incidentResourceTypes } from "@checkstack/incident-common";

const closeIncidentConfig = z.object({
  incidentId: field.resource({
    type: incidentResourceTypes.incident,
    action: "manage",
    label: "Incident",
  }),
});
```

### Narrow a picker to a parent with `within`

When a resource only makes sense together with another field of the same form, set `within` to that sibling field's key. The picker then offers only the children of the picked parent, through the resource type's inheritance edge (`childrenOf`), and nothing until a parent is picked. The SLO form uses it so the health check picker lists only the checks assigned to the chosen system:

```ts
const sloForm = defineForm(
  z.object({
    systemId: field.resource({ type: catalogResourceTypes.system, action: "read", label: "System" }),
    healthCheckConfigurationId: field
      .resource({
        type: healthCheckResourceTypes.configuration,
        action: "read",
        label: "Health check",
        within: "systemId",
      })
      .optional(),
  }),
);
```

`defineForm` throws when `within` names a field the form does not have, or the field itself. The narrowing is a convenience for the picker: the backend still validates the pair (the SLO router rejects a check that is not assigned to the system).

## Non-entity lists with `field.options`

A list that is not a team-scoped resource (users, metric names, log patterns) is a typed reference defined in the owner's `*-common`, and contributed by the owner's frontend through `OptionsResolverSlot`. Any form on any page (automation editor, health-check editor, settings) finds it there.

```ts
// my-plugin-common
import { defineOptionsResolver } from "@checkstack/common";

export const METRIC_NAME_OPTIONS = defineOptionsResolver({ plugin: pluginMetadata, id: "metric-names" });

// my-plugin-backend (or -common) schema
const config = z.object({
  metricName: field.options(METRIC_NAME_OPTIONS, { label: "Metric", searchable: true }),
  label: field.options(LABEL_KEY_OPTIONS, { label: "Label", dependsOn: ["metricName"] }),
});
```

```ts
// my-plugin-frontend/src/index.tsx
import {
  OptionsResolverSlot,
  defineOptionsResolverExtension,
  extensionScope,
} from "@checkstack/frontend-api";

ext.metadata(OptionsResolverSlot, {
  id: "options.metric-names",
  metadata: defineOptionsResolverExtension({
    resolver: METRIC_NAME_OPTIONS,
    resolve: async ({ formValues, hostValues, rpcApi }) => {
      const streamId = hostValues.streamId;
      if (typeof streamId !== "string") return { items: [] };
      const { names } = await rpcApi.forPlugin(MyApi).listMetricNames({ streamId });
      return { items: names.map((name) => ({ value: name, label: name })) };
    },
  }),
}),
```

- `formValues` are the values of the form the field is in; `dependsOn` re-runs the list when a named field changes.
- `hostValues` come from the page through `FormHostProvider`. The health-check editor passes the strategy config, so a collector field can follow the stream chosen in the strategy form.
- Call procedures the field's editors can reach (`instanceAccess: { by: "type" }` for an editor helper), so the list fills for team-scoped managers too.

> [!NOTE]
> Integration providers have their own connection-scoped option ids (`connectionOptions`, `projectOptions`, ...), which the automation editor resolves on the server.

## Custom field kinds and renderers

When none of the builders fits, define a field kind in your `*-common` and contribute a renderer for it. The renderer's `value` type comes from the kind, so a renderer cannot disagree with what the backend and the AI dry run validate.

```ts
// my-plugin-common
import { defineFieldKind, field } from "@checkstack/common";

export const scopeTreeKind = defineFieldKind({
  plugin: pluginMetadata,
  id: "scope-tree",
  valueSchema: z.array(z.string()),
  fallback: "json",
});

const config = z.object({ scopes: field.custom(scopeTreeKind, { label: "Scopes" }) });
```

```tsx
// my-plugin-frontend/src/index.tsx
import { FieldRendererSlot, defineFieldRenderer } from "@checkstack/frontend-api";

ext.slot(FieldRendererSlot, {
  id: "field-renderer.scope-tree",
  ...defineFieldRenderer({ kind: scopeTreeKind, component: ScopeTreeField }),
}),
```

`FieldRendererSlot` is ranked: when two plugins render the same kind, the higher `precedence` wins. A renderer that throws is caught and the field falls back to the kind's `fallback` input with a notice, so one broken renderer never takes the form down. A renderer also receives `issues`, the validation problems inside its value with paths relative to the field, and a kind with no renderer shows a validating JSON/YAML text editor. For list editors see [Step editors](/checkstack/developer-guide/frontend/step-editors/). The built-in `resource` kind is rendered by auth-frontend this way.

## Opaque plugin configs in contracts: `registryConfig`

A platform contract that stores a plugin's config opaquely (an integration connection, a delivery strategy, a sign-in strategy, a telemetry source) marks that field with `registryConfig`. The value stays `Record<string, unknown>` on the wire, and the generated AI dry run validates it against the real part schema.

```ts
import { defineConfigRegistry, registryConfig } from "@checkstack/common";

export const integrationProviderRegistry = defineConfigRegistry({
  plugin: pluginMetadata,
  id: "providers",
  label: "Integration provider",
});

export const CreateConnectionInputSchema = z.object({
  providerId: z.string(),
  name: z.string(),
  config: registryConfig({ registry: integrationProviderRegistry, typeField: "providerId" }),
});

export const UpdateConnectionInputSchema = z.object({
  id: z.string(),
  updates: z.object({
    config: registryConfig({
      registry: integrationProviderRegistry,
      objectIdField: "id",
      mode: "patch",
      secretsKept: true,
    }).optional(),
  }),
});
```

The plugin that owns the registry contributes the validator; it depends only on `@checkstack/backend-api`:

```ts
import { configRegistryValidatorExtensionPoint } from "@checkstack/backend-api";

env.getExtensionPoint(configRegistryValidatorExtensionPoint).register({
  registry: integrationProviderRegistry,
  schemaOf: ({ typeId }) => providerRegistry.getProvider(typeId)?.config?.schema,
  typeIds: () => providerRegistry.getProviders().map((provider) => provider.qualifiedId),
  typeOfObject: async ({ objectId }) => (await store.getConnection(objectId))?.providerId,
});
```

The dry run then rejects an invalid draft with every issue at once, each with a path and a fix: an unknown part id (naming the registered ones), a field the part does not have, a wrong type, a value out of bounds. `mode: "patch"` checks only the fields sent; `secretsKept` accepts an omitted secret on update.

The marker also tells the assistant which fields of the config are secrets, so confirm cards, the audit log and stored conversations mask them. Mark every opaque plugin config for that reason, even when your own procedure validates it: set `validatedByOwner: true` and the generated dry run leaves the check to you. Health checks and automation actions do this.

Three more shapes use the same marker:

- **Configs inside array items.** `registryConfig({ registry, typeKey: "type" })` names the part through a sibling key of the same array item (a status page layout block). The dry run validates each item and reports issues at `draftLayout.<i>.config.<field>`.
- **Registry-served config forms.** A registry entry (a GitOps provider type, a secrets backend) carries a `defineForm` schema. The backend serves `form.toJsonSchema()`, and rejects an invalid save with `configValidationError({ what, issues })` from `@checkstack/backend-api`, which carries every issue keyed by field. The frontend renders the served schema with `DynamicForm`, calls `prepareConfigSubmit` from `@checkstack/ui` before sending (inline errors, blank kept secrets dropped) and `configSaveErrors` on a rejection.
- **Secret fields in such forms.** Blank or omitted keeps the stored value, `SECRET_CLEAR_SENTINEL` clears it, and loaded values never include secrets.

## Durations, numbers and pipes

- `field.duration({ storedAs: "d", min: "1d", max: "90d", integer: true })` keeps a whole-unit column whole (`retentionDays`, `windowMinutes`) and rejects a fraction with "Enter a whole number of days.". `ms` storage is always whole.
- Do not chain `.int()`, `.min()`, `.trim()` or `.describe()` after a `field.*` builder: a clone-producing call drops the hints. Put the constraint in the builder, or wrap a constrained schema with `field.ui(schema, { ... })`.
- To add a duration hint without narrowing a released contract bound (`field.duration` adds `.nonnegative()`), wrap the original number: `field.ui(withConfigMeta({ schema: z.number().positive(), meta: { "x-duration": { storedAs: "s" } } }), { label: "Timeout" })`.
- There is no bytes kind. Store bytes with `field.number({ unit: "bytes" })`; when people edit in MB, convert in a view form (see `sandboxPolicyForm` in `@checkstack/script-packages-common`).
- Hints survive `.optional()`, `.nullable()`, `.default()`, `.prefault()`, `z.preprocess` and `.pipe`, including the hints of fields nested in a prefaulted object.
- The generic renderer edits a plain number whose key ends in `Ms`, `Seconds`, `Secs`, `Minutes`, `Mins`, `Hours` or `Days` with the duration input in that unit. Opt out with `x-duration: false` or an explicit `x-unit`. Number fields show their schema bounds as a hint ("Between 1 and 100.") instead of native `min` / `max` attributes.

## Settings pages

Every `defineSettings` with a UI is rendered by `SettingsForm` from `@checkstack/ui`, which is built on `SchemaForm` and typed from the schema: `onSave` receives `z.output<S>`, and returning `mutateAsync(...)` keeps Save busy. Describe the fields with `field.*` and `defineForm` sections in the `*-common`. A settings section's deep-link field id is the schema key; `SettingsForm` renders it as `id="field-<key>"`.

```tsx
<SettingsForm
  settings={findabilitySettings}
  value={data}
  onSave={(next) => updateSettings.mutateAsync(next)}
/>
```

For a set of a few switches, pass `autoSave`: every valid change is saved at once and the form renders no save bar (`SchemaForm` with `saveBar="none"`). An invalid change stays in the form and is not saved. Opening the page saves nothing: defaults the stored record lacks are shown, never written.

With a Save button, Save stays off until something changed. A `SchemaForm` of your own does the same with `requireChanges`. Settings > Health checks uses it for its one notification default.

## Hand-built forms

Some surfaces stay hand-built (a builder canvas, a dependency graph editor). They use the same pieces:

- **Caller-scoped pickers.** `ScopedResourcePicker` from `@checkstack/auth-frontend` (`resourceType`, `action: "read" | "manage"`, `excludeIds`, `mode="multiple"`) is the shared `ResourcePicker` over `auth.pickResources`, the same source a `field.resource` field uses. `excludeIds` is applied on the server before paging. To show names for ids you already hold, use `useResourceNames({ resourceType, ids })` instead of loading the whole list.
- **Nothing selected is `null`.** Every picker (`ResourcePicker`, `ScopedResourcePicker`, `TeamOwnershipPicker`, `DateTimePicker`, ...) takes and reports `null` while nothing is picked, and `[]` when it picks several. Write your own picker the same way: `useState<string | null>(null)`. Send `value ?? undefined` for an optional field of a procedure. `scripts/picker-empty-value.test.ts` checks it.
- **Dates and times.** `DateTimePicker` shows and takes times in the user's display time zone and names that zone next to the time. The value is a plain instant (`Date`), so save it as it is and never read it back with `getHours()`. With `dateOnly` it picks a calendar day, which has no zone: read that with `getFullYear()`, `getMonth()` and `getDate()`.
- **Short local lists.** To pick from a list you already hold (your own teams, the environments a scope source returns), give `ResourcePicker` the pair from `useLocalResourceSource({ items })` (`@checkstack/ui`): it sorts by name, filters by substring and keeps a selected id that left the list visible. Memoize `items`. Never hand-roll a search box over a checkbox list.
- **Layout.** Fields side by side go in `FormGrid` with `FormRow` children, never a hand-rolled `grid` / `flex` row; see [Form layout](/checkstack/developer-guide/frontend/form-layout/).
- **Primitives.** `FormRow`, `FieldGroup`, `NumberInput`, `DurationInput`, `Select` and `KeyValueEditor` (`keyLabel`, `valueLabel`, `addLabel`, `emptyText`; duplicate keys are marked inline) from `@checkstack/ui`.
- **Errors.** Validation never goes in a toast: pass it to `FormRow` as `error`, revealed on the first submit (`useFormErrors` does that for simple forms, `requiredMessage` from `@checkstack/common` words an empty field), and show save errors with a `FormError` above the footer.
- **No branching on built-in ids.** A frontend never switches or compares over `BUILTIN_*_IDS`. Derive defaults (`schema.parse({})`), editors and behavior from the part's schema or its declared metadata.

Plugin field kinds in use today: `telemetry.sample-rate` (a fraction from 0 to 1 edited as a percentage) and `tracestream.sampling-policy` (the trace tail-sampling policy). Status page widgets declare editor parts for keys the shared form cannot draw: `defineWidgetEditorPart({ id, schema })` in the owning `*-common`, attached with `withWidgetEditorParts(schema, [part])`, and a renderer contributed with `defineStatusWidgetEditorPart({ scope: ext, id, part, component })`.

## GitOps kinds from the same form

A GitOps kind derives its spec from the editor form with `toGitOpsSpec({ form, refs?, omit?, rename?, override?, describe?, keepDefaults? })` from `@checkstack/gitops-common`, so the kind, the form and the propose tool cannot drift. `refs` swaps a `field.resource` field for an entity reference (`{ apiVersion: checkstack.dev/v1, kind: System, name }`). Defaulted fields become optional in the spec. A form with object-level checks must be used unchanged (`keepDefaults`, no mapping). The SLO, health check, automation, satellite, system, group and environment kinds are derived this way, and `scripts/fixtures/gitops-kind-examples.json` freezes the documented examples so existing YAML keeps parsing.

```ts
import { toGitOpsSpec } from "@checkstack/gitops-common";
import { sloObjectiveForm } from "@checkstack/slo-common";

export const sloSpec = toGitOpsSpec({
  form: sloObjectiveForm,
  refs: {
    systemId: { as: "systemRef", kind: "System", description: "The system the SLO is for." },
  },
  describe: { target: "Availability target in percent, for example 99.9." },
});
```

## Test a form

The schema is the form, so most of it is tested without a browser:

```ts
import { expect, it } from "bun:test";
import { httpProbeForm } from "./probe-form";

it("asks for a full URL", () => {
  const result = httpProbeForm.schema.safeParse({ url: "example.com" });
  expect(result.success).toBe(false);
});

it("serves the token as a secret", () => {
  expect(httpProbeForm.toJsonSchema()).toMatchObject({
    properties: { apiToken: { "x-secret": true } },
  });
});
```

To click through the form, render the page with `renderPlugin` (see [Frontend testing](/checkstack/developer-guide/testing/frontend-testing/)).

## Guards

In this repository, `bun run test:forms` runs the repo-wide guards (they also run in `bun run test`). All of them are strict: there is no baseline, so any finding fails.

| Guard | Fails when |
| --- | --- |
| `scripts/form-hints.test.ts` | a registered config schema does not convert to JSON Schema, or a field lacks a label, enum labels or `field.duration` for a time span, or its texts say "optional" (the form writes that itself) |
| `form-interaction.guard.test.tsx` in `core/ui` | opening a registered form with a saved record counts as a change, or an empty required field does not say once what it needs |
| `scripts/form-controls.test.ts` | frontend code has a native `<select>` or a number input for a time span |
| `scripts/form-layout.test.ts` | frontend code has a raw `<label>`, a native `<datalist>`, an `h-*` class on a control, or a hand-rolled row of labeled controls instead of `FormGrid` |
| `scripts/form-references.test.ts` | a `field.resource` type is not registered, a `field.options` ref is not defined in a `*-common` or not contributed by a frontend, or a `field.custom` kind has no renderer |
| `scripts/registry-config-validators.test.ts` | a `registryConfig` marker has no validator, or the generated dry run does not report every issue of an invalid config |
| `scripts/settings-forms.test.ts` | a `defineSettings` in a `*-common` package is not rendered through `SettingsForm` / `SchemaForm`, or a settings deep link names a field that does not exist |
| `scripts/builtin-id-branches.test.ts` | a frontend switches or compares over a registry's `BUILTIN_*_IDS` |
| `scripts/validation-toasts.test.ts` | a `toast.error` / `toast.warning` carries validation wording |
| `scripts/toggle-accessible-name.test.ts` | a `Toggle` named by `id` has no `Label htmlFor` pointing at it (`ToggleProps` already requires `aria-label`, `aria-labelledby` or `id` by type) |
| `scripts/automation-config-enums.test.ts` | an automation action or trigger accepts an out-of-enum config value in the dry run |
| `scripts/collector-assertable-paths.test.ts` | a collector's result contract declares no assertable field, a field missing from its result schema, a kind that does not fit the field, or default rules the validator rejects |
