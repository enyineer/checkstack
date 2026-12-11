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
  apiToken: field.secret({ label: "API token", allowReference: true, advanced: true }).optional(),
  systemId: field.resource({ type: catalogResourceTypes.system, action: "read", label: "System" }),
});
```

| Builder | Stored as | Renders as |
| --- | --- | --- |
| `field.text({ format?, minLength?, maxLength? })` | `string` | Input; `url` / `email` / `regex` checked on blur |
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
> `field.duration` never migrates data. Set `storedAs` to the unit the field already stores (`"ms"`, `"s"`, `"min"`, `"h"`, `"d"`, or `"object"` for the single-unit `{ minutes: 5 }` shape) and the input converts on the way in and out. Bounds use readable literals (`"30s"`, `"24h"`), and their errors read "Must be at least 1 second.".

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

`SchemaForm` (from `@checkstack/ui`) renders a `FormDefinition` with the platform's validation behaviour:

- **Error summary on submit.** Saving an invalid form shows a summary that links to each field.
- **Inline errors after the first submit, then live.** Nothing turns red while you type a new form; after the first submit every change re-validates.
- **Format errors on blur.** A malformed URL or e-mail is flagged when you leave the field.
- **Sticky save bar** with the form summary, an "Unsaved changes" note and Discard while the form is dirty, and Save (`saveBar="static"` for dialogs).
- **Low-power friendly.** The form uses no blur and no infinite animation, so it needs no `isLowPower` fallback; controls inside it follow `usePerformance()`.

```tsx
import { SchemaForm } from "@checkstack/ui";
import { httpProbeForm } from "@checkstack/my-plugin-common";

export function ProbeSettings({ initial, onSave }: ProbeSettingsProps) {
  const [value, setValue] = React.useState<Record<string, unknown>>(initial);
  return (
    <SchemaForm
      form={httpProbeForm}
      value={value}
      onChange={setValue}
      initialValue={initial}
      onDiscard={() => setValue(initial)}
      onSubmit={async (parsed) => onSave(parsed)}
      keepExistingSecretFields={["apiToken"]}
      submitLabel="Save probe"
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

## Non-entity lists with `field.options`

A list that is not a team-scoped resource (users, metric names, log patterns) is a typed reference defined in the owner's `*-common`, and contributed by the owner's frontend through `OptionsResolverSlot`. Any form on any page (automation editor, health-check editor, settings) finds it there.

```ts
// my-plugin-common
import { defineOptionsResolver } from "@checkstack/common";

export const METRIC_NAME_OPTIONS = defineOptionsResolver({ id: "myplugin.metric-names" });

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
      if (typeof streamId !== "string") return [];
      const { names } = await rpcApi.forPlugin(MyApi).listMetricNames({ streamId });
      return names.map((name) => ({ value: name, label: name }));
    },
  }),
}),
```

- `formValues` are the values of the form the field is in; `dependsOn` re-runs the list when a named field changes.
- `hostValues` come from the page through `FormHostProvider`. The health-check editor passes the strategy config, so a collector field can follow the stream chosen in the strategy form.
- Call procedures the field's editors can reach (`instanceAccess: { by: "type" }` for an editor helper), so the list fills for team-scoped managers too.

> [!NOTE]
> `AutomationOptionsResolverSlot` and `HealthCheckConfigOptionsResolverSlot` are removed. Entity ids moved to `field.resource`, every other list to `OptionsResolverSlot`. Integration providers keep their connection-scoped option ids (`connectionOptions`, `projectOptions`, ...), which the automation editor resolves on the server.

## Custom field kinds and renderers

When none of the builders fits, define a field kind in your `*-common` and contribute a renderer for it. The renderer's `value` type comes from the kind, so a renderer cannot disagree with what the backend and the AI dry run validate.

```ts
// my-plugin-common
import { defineFieldKind, field } from "@checkstack/common";

export const scopeTreeKind = defineFieldKind({
  id: "myplugin.scope-tree",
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

`FieldRendererSlot` is ranked: when two plugins render the same kind, the higher `rank` wins. A renderer that throws is caught and the field falls back to the kind's `fallback` input with a notice, so one broken renderer never takes the form down. The built-in `resource` kind is rendered by auth-frontend this way.

## Opaque plugin configs in contracts: `registryConfig`

A platform contract that stores a plugin's config opaquely (an integration connection, a delivery strategy, a sign-in strategy, a telemetry source) marks that field with `registryConfig`. The value stays `Record<string, unknown>` on the wire, and the generated AI dry run validates it against the real part schema.

```ts
import { defineConfigRegistry, registryConfig } from "@checkstack/common";

export const integrationProviderRegistry = defineConfigRegistry({
  id: "integration.providers",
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

## Guards

`bun run check:forms` runs the repo-wide guards (they also run in `bun run test`):

| Guard | Fails when |
| --- | --- |
| `scripts/form-hints.test.ts` | a registered config schema does not convert to JSON Schema, or a NEW field lacks a label, enum labels or `field.duration` for a time span (ratchet baseline in `scripts/fixtures/form-hints-baseline.json`) |
| `scripts/form-controls.test.ts` | frontend code adds a native `<select>` or a number input for a time span (ratchet baseline per file) |
| `scripts/form-references.test.ts` | a `field.resource` type is not registered, a `field.options` ref is not defined in a `*-common` or not contributed by a frontend, or a `field.custom` kind has no renderer |
| `scripts/registry-config-validators.test.ts` | a `registryConfig` marker has no validator, or the generated dry run does not report every issue of an invalid config |

When a ratchet guard reports a fixed finding, re-record its baseline (`UPDATE_FORM_HINTS_BASELINE=1` or `UPDATE_FORM_CONTROLS_BASELINE=1` with the test) so the gain is kept. Never re-record to hide a new finding.
