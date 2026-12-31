---
title: "Config schema markers"
description: "Reference for the x- markers a config schema carries, and how generated forms render them and keep secrets out of the browser."
---

This is the reference for the `x-` markers a config schema carries. To declare a form, start with [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/): `field.*` sets these markers for you.

A served schema MUST go through `toJsonSchema()` from `@checkstack/common`. Zod's own `toJSONSchema()` drops the markers, so a secret would render as plain text:

```typescript
import { toJsonSchema } from "@checkstack/common";

const jsonSchema = toJsonSchema(mySchema); // carries x-secret and every other marker
```

## All markers

The types are in [`ConfigMeta`](https://github.com/enyineer/checkstack/blob/main/core/common/src/zod-config.ts). The markers with a section below have more to say.

| Marker | Set with | Meaning |
| --- | --- | --- |
| `x-secret` | `secret()`, `field.secret` | Encrypted at rest and never returned |
| `x-secret-reference` | `field.secret({ allowReference: true })` | The secret may also be a `${{ secrets.NAME }}` reference |
| `x-secret-env` | `withConfigMeta` on a record | Maps environment variable names to secrets |
| `x-templatable` | `configString` | `{{ ... }}` is rendered at run time |
| `x-destination` | `configString`, `configNumber` | Says where credentials are sent |
| `x-step-destination` | `configString` | The same for an address the collector renders itself, such as a flow step's URL |
| `x-options-resolver`, `x-depends-on`, `x-searchable` | `field.options` | A dropdown filled at run time |
| `x-options-style` | `configString` | `select` (default) or `catalog`: a dialog that shows each option's description |
| `x-resource` | `field.resource` | A picker over systems, checks, streams and other objects |
| `x-hidden` | `configString` | Not shown in the form |
| `x-hidden-when` | `hiddenWhen` hint | `{ authMode: ["none"] }` hides the field while `authMode` is `none` |
| `x-section` | `section` hint | The form section the field is in |
| `x-advanced` | `advanced` hint | Under **More options** |
| `x-order` | `order` hint | Position in its section, lower first |
| `x-placeholder` | `placeholder` hint | Example text in an empty input |
| `x-width` | `width` hint | `sm`, `md` or `full` |
| `x-help` | `help` hint | The text behind the **i** button |
| `x-enum-labels`, `x-enum-style` | `field.enum` | A label per value; select, segmented control or cards |
| `x-unit` | `field.number({ unit })` | The unit next to the number |
| `x-multiline` | `field.textarea` | A text area |
| `x-duration` | `field.duration` | A number with a time unit |
| `x-key-value` | `field.keyValue` | Labels of a key-value editor |
| `x-color` | `field.color` | A color picker |
| `x-editor-types`, `x-script-testable` | `field.code` | A code editor, with a test panel |
| `x-field-kind`, `x-field-options` | `field.custom` | A field your plugin draws itself |
| `x-secret-id` | `secret({ id })` | The key a stored secret is kept under |
| `x-sections` | `defineForm({ sections })` | The sections of the form: id, title and description |
| `x-messages` | `Text` labels and hints | The message ids behind the texts, for translation |
| `x-registry-config` | `registryConfig()` | The object holds the config of a registered item, such as a strategy |

## From the schema to the form

### 1. Serve the schema

```typescript
import { implementContract } from "@checkstack/backend-api";
import {
  toRegistryMetaDto,
  toJsonSchema,
  configString,
  configNumber,
  secret,
  configBoolean,
  withConfigMeta,
} from "@checkstack/common";
import { myPluginContract } from "@acme/myplugin-common";

// Contract-based implementation; correlation and auth are already applied
const os = implementContract(myPluginContract);

export const createMyPluginRouter = ({ registry }: { registry: ProviderRegistry }) => {
  return os.router({
    // Auth and access rules auto-enforced from contract meta
    getProviders: os.getProviders.handler(async () =>
      registry.entries().map(({ id, definition }) => ({
        // id, label, description, icon
        ...toRegistryMetaDto({ definition, id }),
        configVersion: definition.config.version,
        configSchema: toJsonSchema(definition.config.schema),
      })),
    ),
  });
};
```

### 2. Declare the schema

```typescript
import { z } from "zod";
import { configNumber, configString, secret } from "@checkstack/common";

const configSchema = z.object({
  host: configString({}).default("localhost").describe("API host"),
  port: configNumber({}).default(443).describe("API port"),
  apiKey: secret().max(4096).describe("API authentication key"),  // Marked as secret
  username: configString({}).optional().describe("Username"),
  password: secret().max(4096).optional().describe("Password"),   // Marked as secret
});
```

### 3. Render it

`PluginConfigForm` is the picker of one plugin plus its form. For one schema without a picker use `SchemaForm`.

```tsx
import { PluginConfigForm } from "@checkstack/ui";

<PluginConfigForm
  label="Queue provider"
  plugins={plugins} // { id, label, description?, configSchema }[]
  selectedPluginId={selectedPluginId}
  onPluginChange={selectPlugin}
  config={config}
  onConfigChange={setConfig}
  // The schema's defaults are no edit: fill the saved copy too.
  onDefaultsFilled={fillDefaults}
  storedSecretFields={storedSecretFields}
/>
```

## Input or output schema

`toJsonSchema(schema, { io })` defaults to zod's output mode, which lists every field that has a `.default()` under `required`. For a schema that describes what a caller SENDS (an AI tool or MCP input), use `toInputJsonSchema(schema)` instead, so defaulted fields stay optional.

## The markers in detail

### `secret()` - Sensitive data

Use for passwords, API keys, tokens, and other sensitive data:

```typescript
const schema = z.object({
  apiKey: secret().max(4096).describe("API authentication key"),
  password: secret().max(4096).optional().describe("Optional password"),
});
```

**Features:**
- Renders as password input with show/hide toggle
- Encrypted at rest and removed from every read, wherever it sits in the schema: a nested object, an array item, a record value or a union branch
- On edit the form says "A value is stored. Leave empty to keep it.", and offers "Clear" when the field is optional

A plain `z.string()` gives you none of this: the credential is stored and returned as it is.

### `configString({ "x-templatable": true })` - Templatable fields

Use for string fields whose value is rendered through the template engine at execute time, so authors can reference per-run values like an environment's custom fields:

```typescript
const schema = z.object({
  // Rendered against { environment, check, system } per run, e.g.
  // "{{ environment.baseUrl }}/healthz". Validation that inspects the
  // concrete value (such as `.url()`) must run POST-render.
  url: configString({ "x-templatable": true }).describe(
    "Full URL. Supports {{ environment.baseUrl }} etc.",
  ),
});
```

**Features:**

- Rendered per environment by the shared `renderTemplatableConfig` pass in the executor, **after** the secret pass and **before** the collector runs. Only `x-templatable` fields are rendered; everything else is passed through verbatim.
- References `{{ environment.<key> }}`, `{{ check.* }}`, `{{ system.* }}`. Missing paths render to an empty string (`strict: false`).
- The config editor shows a live **Preview** line beneath the field (pass `templatePreviewContext` to `DynamicForm`). The preview uses `renderTemplatePreview` from `@checkstack/template-engine`, the same logic the executor uses, so the preview never diverges. The health-check editor builds that context from an author-picked environment from the catalog environment helpers in `@checkstack/catalog-common` (`environmentToPreviewFields`), and offers it on BOTH the strategy (connection) form and each collector form; the picker is shown only when a config schema actually has an `x-templatable` field.
- A single-line templatable string field shows a small **Templating** badge next to its label (a discoverability affordance, independent of `.describe()` prose), and - when a `templateCompletionProvider` is supplied - renders a `TemplateValueInput` with `{{ … }}` autocomplete. The health-check editor seeds that provider with the fixed `environment.* / check.* / system.*` namespace via `createReferenceCompletionProvider` from `@checkstack/ui`, and passes `templatableFieldsOnly` so ONLY `x-templatable` fields become template inputs (the automation editor omits that flag, so every string field templates).
- **Must not** be combined with `x-secret` / `x-secret-env` on the same field. Secrets and templating are resolved in separate ordered passes (secrets first), and `assertNoSecretTemplatableConflict` rejects a both-marked field when the plugin loads.

> [!IMPORTANT]
> Because a templatable field's stored value can contain `{{ }}`, schema validation that inspects the concrete value (e.g. `z.string().url()`, `.min(1)`) cannot run at store time. Store the field as a plain `configString`, then re-validate the **rendered** value where it is consumed: a collector re-validates in `execute()` and returns a `CollectorResult` with a populated `error` (the HTTP collector re-parses its rendered `url` and returns "Rendered URL is invalid"); a strategy re-validates its rendered connection fields (host, database, user, base URL) in `connect()` and THROWS on an empty / invalid render. Both map to a transport failure, so an empty render never reads as healthy. Optional fields (SNI, DNS nameserver) are marked templatable but left un-guarded, since an empty render is a legitimate "unset".

### `{ "x-help": { ... } }` - Rich field help

Use when one `.describe()` sentence is not enough to explain a field. The config form renders an **i** button (`FieldHelp` from `@checkstack/ui`) next to the label that opens a short popover with a summary, details, an example and an optional docs link. The object is part of the served JSON Schema, so AI agents read the same text.

```typescript
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";

const schema = z.object({
  channel: configString({
    "x-help": {
      summary: "The Slack channel the message is posted to.",
      details: "The bot must be a member of the channel.",
      example: "#ops-alerts",
      docsPath: docsPath({ slug: APP_DOC_SLUGS.integrations }),
    },
  }).describe("Slack channel."),
});
```

Keep `summary` to one sentence and `example` to a value an author could paste. `docsPath` is a link to a page of the platform docs, built with `docsPath()` (never typed by hand): it is a same-origin path, so it works on the operator's own domain and shows the docs of the running version. `bun run check:docs-links` fails when a link is written by hand or names a page or heading that does not exist; to link a new page, add its slug to `APP_DOC_SLUGS` in `@checkstack/common`. Text that is read outside the app (a CLI message, a log line) uses `docsUrl()`, the absolute address on the public docs site. Help adds detail; it does not repeat the label or the `.describe()` text.

Every field kind renders the button: text, textarea, secret, multi-type editor, picker (`x-options-resolver`, with or without the template toggle), enum, number, boolean, array and JSON record. Attach help to a non-string field with `configNumber` / `configBoolean`, or with `withConfigMeta` for an enum, array or record. Metadata set on an `.optional()` / `.default()` wrapper is merged over the inner schema's, so wrapping a helper that already returns a default (such as `requestTimeoutMs()`) keeps the help:

```typescript
import { requestTimeoutMs } from "@checkstack/backend-api";

const schema = z.object({
  method: withConfigMeta({
    schema: z.enum(["POST", "PUT"]),
    meta: { "x-help": { summary: "The HTTP method the receiver expects." } },
  }).default("POST"),
  dryRun: configBoolean({
    "x-help": { summary: "Validate without sending anything." },
  }).optional(),
  timeout: withConfigMeta({
    schema: requestTimeoutMs(),
    meta: { "x-help": { summary: "How long to wait for a response, in milliseconds." } },
  }),
});
```

Apply `withConfigMeta` to a schema you own (a local one, or a `.describe()` copy of a shared enum), never to a shared schema instance: the metadata would then appear everywhere that instance is used.

Automation actions use the same mechanism for their config fields, so the action form in the automation editor and the `automation.getCapabilitySchema` AI tool show the same help. The automation editor's own fields (triggers, conditions, templating, run as, concurrency) take their help from `AUTOMATION_FIELD_HELP` in `@checkstack/automation-common`, which is also rendered into the automation AI guidance section "Automation field reference".

### `{ "x-destination": true }` - Destination fields

Mark every field that defines where a probe connects or sends credentials (host, URL, base URL, port, proxy URL) in a strategy or collector config schema that also has `x-secret` fields. The marker is pure metadata and combines with any other key, including `x-templatable`:

```typescript
const schema = z.object({
  host: configString({ "x-templatable": true, "x-destination": true }),
  port: configNumber({ "x-destination": true }).int().default(22),
});
```

A health-check update that changes a destination field while keeping a stored secret requires the caller to re-enter that secret unless they may use secrets. See [kept secrets and destination changes](/checkstack/developer-guide/backend/secrets/#kept-secrets-and-destination-changes).

### `configString({ "x-color": true })` - Hex colors

Use for hex color values (e.g., brand colors, theme colors):

```typescript
const schema = z.object({
  // With default value
  primaryColor: configString({ "x-color": true }).default("#3b82f6").describe("Primary brand color"),
  // Optional without default
  accentColor: configString({ "x-color": true }).optional().describe("Accent color"),
});
```

**Features:**
- Renders as color picker with swatch + text input
- Shows a picker for `#RGB` or `#RRGGBB` values. The schema itself is a plain string: add a `.regex()` when a wrong value must be refused
- Supports optional default values

### `configString({ "x-options-resolver": ... })` - Dynamic dropdowns

Use for fields that need to fetch options dynamically from the backend:

```typescript
const schema = z.object({
  // Basic options resolver
  projectKey: configString({
    "x-options-resolver": "projectOptions",
  }).describe("Jira project"),
  
  // With dependencies (refetches when dependent fields change)
  issueTypeId: configString({
    "x-options-resolver": "issueTypeOptions",
    "x-depends-on": ["projectKey"],
  }).describe("Issue type"),
  
  // With searchable dropdown for many options
  fieldKey: configString({
    "x-options-resolver": "fieldOptions",
    "x-depends-on": ["projectKey", "issueTypeId"],
    "x-searchable": true,
  }).describe("Jira field"),
});
```

**Features:**
- Renders as a dropdown that fetches options from backend
- `x-options-resolver`: Name of the resolver function to call
- `x-depends-on`: Array of field names that trigger refetch when changed
- `x-searchable`: When true, renders a searchable dropdown with filter input inside

> [!IMPORTANT]
> If a resolver reads a SIBLING field of the same form (e.g. a variable picker
> that resolves against the form's own `patternId`), that sibling MUST be
> listed in `x-depends-on` - the form only re-fetches options when a declared
> dependency changes. Without it the fetch runs once at mount (before the
> sibling has a value) and the dropdown stays empty forever.

`configNumber` fields support `x-options-resolver` too. Resolver options
always carry string `value`s; for a `number`/`integer` field the form coerces
the picked option back to a number before storing it (and matches a stored
number against its string option), so the saved config passes the backend's
`z.number()` schema:

```typescript
const schema = z.object({
  variableIndex: configNumber({
    "x-options-resolver": "logstreamVariableIndex",
    "x-depends-on": ["patternId"],
  })
    .int()
    .min(0)
    .describe("Which wildcard position to aggregate"),
});
```

**Implementation requirements:**
The provider must implement `getConnectionOptions()` to handle resolver calls. See [Integration Providers](/checkstack/developer-guide/backend/integrations/providers/#dynamic-options-for-action-config-forms) for details.

#### Pickers over platform entities

A field that holds the id of a system, incident, maintenance, health check, dependency or stream is a `field.resource` (or the raw `"x-resource"` hint), not an options list. The picker searches on the server and offers only what the signed-in user may read or manage:

```typescript
import { field } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";

const schema = z.object({
  systemIds: z
    .array(
      configString({
        "x-resource": { type: catalogResourceTypes.system, action: "read" },
      }).describe("An affected system"),
    )
    .min(1)
    .meta({ title: "Affected systems" }),
  ownerId: field.resource({ type: catalogResourceTypes.system, action: "manage", label: "Owner" }),
});
```

A list that is not a resource (users, metric names, log patterns) is a `defineOptionsResolver` reference from the owner's `*-common`, used as `"x-options-resolver": REF.id` or `field.options(REF)`, for example `AUTH_USER_OPTIONS_RESOLVER` from `@checkstack/auth-common`. Metadata on a primitive array's item (as above) is carried onto `items` in the JSON schema, so each row renders as a picker.

In a form that templates values (the automation editor), every picker renders as **pick or template**: a picker by default, with a **Template** switch for `{{ ... }}` values. A template value opens in template mode, so the stored value is always visible. See [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/) for contributing an options list or a field renderer.

### Field labels: `title` and the humanized fallback

A form labels a field with its `title` (zod `.meta({ title })`) when set. Otherwise the key is humanized: `connectionId` becomes "Connection ID", `dedupe_open_for_system` becomes "Dedupe open for system", `baseUrl` becomes "Base URL". Set a `title` when the humanized key is not the clearest name (`systemIds` reads better as "Affected systems"). A field with a `.default()` is not marked required, because the operator never has to fill it in.

### `configString({ "x-hidden": true })` - Auto-populated fields

Use for fields that are auto-populated and should not be shown in the form:

```typescript
const schema = z.object({
  // Hidden field (auto-populated)
  connectionId: configString({ "x-hidden": true }).describe("Connection ID (auto-populated)"),
  
  // Normal visible fields
  name: configString({}).describe("Subscription name"),
});
```

**Features:**
- Field is hidden from the form UI
- Value is typically set programmatically
- Useful for connection IDs or other auto-populated values

### `configString({ "x-editor-types": [...] })` - Multi-type editor

Use for string fields that support multiple input formats with dynamic editing modes:

```typescript
const schema = z.object({
  // HTTP request body with multiple format options
  body: configString({
    "x-editor-types": ["none", "raw", "json", "yaml", "xml", "formdata"],
  }).optional().describe("Request body"),

  // Template field with structured data support
  template: configString({
    "x-editor-types": ["json", "yaml", "xml"],
  }).describe("Template content"),

  // Simple template with just raw text
  bodyTemplate: configString({
    "x-editor-types": ["raw"],
  }).optional().describe("Custom body template"),

  // Documentation with markdown support
  notes: configString({
    "x-editor-types": ["raw", "markdown"],
  }).optional().describe("Notes or documentation"),
});
```

**Available Editor Types:**

Text / markup editors (template-able):
- `"none"`: Disabled input (value is cleared/undefined)
- `"raw"`: Plain text textarea
- `"json"`: JSON code editor with syntax highlighting and auto-indentation
- `"yaml"`: YAML code editor with syntax highlighting and auto-indentation
- `"xml"`: XML/HTML code editor with tag highlighting
- `"markdown"`: Markdown editor with syntax highlighting
- `"formdata"`: Key-value pair editor (URL-encoded format)

Native-code editors (NOT template-able):
- `"typescript"` / `"javascript"`: code editor with full TypeScript type-checking
- `"shell"`: shell code editor with `$env` autocomplete

**Common features:**
- Dropdown selector when multiple types are available
- Auto-detects initial editor type from existing value
- Automatic format conversion when switching between types
- All formats serialize to a single string for storage

### How a field accesses run context

There is exactly **one** context-access mechanism per field kind. They
never overlap, because `{{ }}` template text is not
valid TypeScript and Monaco can't type it:

| Field kind | Mechanism | Driven by |
| --- | --- | --- |
| Plain single-line string | `{{ … }}` templates | `templateCompletionProvider` |
| Text / markup editor (`raw`, `json`, `yaml`, `xml`, `markdown`, `formdata`) | `{{ … }}` templates | `templateProperties` |
| `typescript` / `javascript` editor | a typed `context` object | `typeDefinitions` |
| `shell` editor | `$`-prefixed env vars | `shellEnvVars` |

> [!IMPORTANT]
> Code editors (`typescript` / `javascript` / `shell`) deliberately do
> **not** offer `{{ }}` autocomplete and their
> `{{ }}` markers are left un-rendered at run time.
> Use the native mechanism instead: a `context` object for TS/JS, `$ENV`
> vars for shell. This keeps a single, unambiguous way to read context in
> each editor.

### `configString({ "x-script-testable": true })` - Inline script testing

Mark a code field (one whose `x-editor-types` includes `typescript`,
`javascript`, or `shell`) as testable. When the owning page passes a
`scriptTestRenderer` to `DynamicForm`, a `ScriptTestPanel` appears beneath
the editor so operators can run the script against an editable sample
context and see the return value, stdout, stderr, exit code, and duration
without dispatching a whole automation.

```typescript
const schema = z.object({
  // A testable TypeScript action script
  script: configString({
    "x-editor-types": ["typescript"],
    "x-script-testable": true,
  }).describe("Default-export a function that receives `context`."),
});
```

The flag only governs *where* the panel renders; the panel itself is
inert until the page supplies the renderer. Wire it like the automation
action editor does:

```tsx
import { automationScriptTestRenderer } from "./editor/ScriptTestRenderer";

<DynamicForm
  schema={configSchema}
  value={formValue}
  onValueChange={setFormValue}
  onDefaultsFilled={fillDefaults}
  typeDefinitions={typeDefinitions}
  shellEnvVars={shellEnvVars}
  scriptTestRenderer={automationScriptTestRenderer}
/>
```

The renderer owns the RPC call (`testScript`) and the sample-context
state; `@checkstack/ui` stays plugin-agnostic. Tests run on the central
backend with the same subprocess isolation and `SAFE_ENV_VARS` env as the
real action, so packages cannot read backend secrets. Real satellite runs
may differ; the panel notes this.

**Health-check collectors** use the same machinery: the inline-script
(TypeScript) and shell `script` collector fields are `x-script-testable`,
and the collector editor passes a renderer wired to `testCollectorScript`.
The collector test context is `{ config, check?, system? }`, auto-seeded
from the live collector config plus placeholder check / system metadata.

**Load from run (replay).** The `ContextSampleEditor` accepts an optional
`runPicker` slot. The automation editor fills it with its shared "Example
data" picker (the same choice every editor test tool uses, kept in the
registry context and preselected by `?exampleRun=<runId>`). For a picked
run the panel calls `getRunScopeForReplay` to seed the sample context
(trigger + persisted artifacts, plus variables / loop state when the run's
durable scope snapshot is still present); otherwise it seeds from
`getExampleScope` (latest run, or the schema example). Both procedures
apply the same key redaction (`redactSensitive`), so every tool shows
identical values for one run. Health-check
executions do **not** persist the script / config / check / system that
produced a result, so there is no health-check replay - auto-seed is the
only context source for collector tests.

**Template autocomplete (text/markup fields).** When the parent
`DynamicForm` receives `templateProperties`, the text/markup editor types
show suggestions when typing `{{`:

```tsx
<DynamicForm
  schema={configSchema}
  value={formValue}
  onValueChange={setFormValue}
  onDefaultsFilled={fillDefaults}
  templateProperties={[
    { path: "payload.incident.title", type: "string" },
    { path: "payload.incident.severity", type: "string" },
  ]}
/>
```

**Staged completion (plain single-line string fields).** Single-line
string fields render a bare input by default. Pass a
`templateCompletionProvider` to render them as a `TemplateValueInput`
with staged field / comparator / value / filter completion inside
`{{ … }}` blocks (the automation editor uses this for
fields like a log action's `message`). The prop is opt-in, so other
consumers are unaffected.

#### Template namespaces and reference syntax

Inside `{{ … }}` blocks the top-level namespaces are
**plural**: `artifacts`, `variables`, plus `trigger`, `repeat`, and
`now`. The autocomplete (`{{` typeahead) and the `fx`
variable picker insert the runtime-parseable form for you, so you rarely
hand-write these, but the rules matter when editing existing templates:

- **Variables** use `variables.<name>`. If the name is not a plain
  identifier, switch to bracket notation:

  ```text
  {{ variables.myVar }}
  {{ variables["weird-name"] }}
  ```

- **Artifacts** are referenced by the producing action's `id`, then by the
  artifact's local name:
  `{{ artifacts.<actionId>.<artifactName>.<field> }}`.
  For example, an action with `id: open_jira` that produces the
  `integration-jira.issue` artifact (local name `issue`) is referenced as:

  ```text
  {{ artifacts.open_jira.issue.issueKey }}
  ```

  Action ids are identifiers (letters, digits, underscore - no dots or
  hyphens), so the path is plain dot notation; no bracket notation is
  needed. Referencing by action id - not by artifact type - is what lets
  two actions of the same type (e.g. two "create Jira issue" steps) be
  addressed independently.

- **Array values** can be referenced whole or indexed by a numeric
  index. Arrays of arrays work too:

  ```text
  {{ artifacts.open_jira.issue.tags }}
  {{ artifacts.open_jira.issue.tags[0] }}
  {{ artifacts.open_jira.issue.comments[0].author }}
  ```

> [!IMPORTANT]
> These `{{ }}` namespaces apply only to text/markup
> fields. They share the same keying as the typed `context` object used by
> TS/JS script actions (`context.artifacts.open_jira.issue`,
> `context.var`, ...) and the `$CHECKSTACK_*` env vars used by shell
> actions. See the next two sections for those.

**Typed context (TS/JS editors).** Pass `typeDefinitions` (a
`declare const context: …` string) and the editor types the `context` global.
The automation editor builds this per-automation via
`generateAutomationContextTypes`, so `context.trigger.payload` is the
discriminated union over the automation's subscribed triggers, with
`context.artifacts.<actionId>.<artifactName>` / `context.var` /
`context.repeat` in scope.

**Env vars (shell editor).** Pass `shellEnvVars` (a `{ name, description }[]`)
and the shell editor autocompletes them after `$`. The automation editor
derives these from the run scope with the shared `toShellEnvKey` rule, so
the names match the `$CHECKSTACK_*` vars the backend injects at run time.

## Handle secrets

### Mark every credential

Use `secret()` for any sensitive data:
- Passwords
- API keys
- Authentication tokens
- Private keys
- Database connection strings with credentials

```typescript
const schema = z.object({
  // Regular field
  timeout: configNumber({}).default(5000),
  
  // Secret field
  accessToken: secret().max(4096).describe("OAuth access token"),
});
```

### Optional and required secrets

A secret is required unless you make it optional. Never give it a default:

```typescript
const schema = z.object({
  // Optional secret (can be empty)
  password: secret().max(4096).optional().describe("Password"),
  
  // Required secret: the form asks for it once and keeps it afterwards
  apiKey: secret().max(4096).describe("API Key"),
});
```

### Return a stored config without its secrets

When returning current configuration to the frontend for editing:

```ts
import { readConfigView } from "@checkstack/backend-api";

getConfiguration: os.getConfiguration.handler(async ({ input }) => {
  const provider = registry.get(input.providerId);
  if (!provider) throw notFound({ what: "Provider", id: input.providerId });
  // { config, storedSecretFields }: no secret, plus the paths of those stored
  return readConfigView({
    configService,
    id: input.providerId,
    config: provider.config,
  });
}),
```

Never return `configService.get(...)`: it holds the decrypted secrets.

## Testing

Verify schema conversion includes secret metadata:

```typescript
import { describe, test, expect } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import { myPluginConfigSchema } from "./schema";

describe("Plugin Config Schema", () => {
  test("should mark password field as secret", () => {
    const jsonSchema = toJsonSchema(myPluginConfigSchema);
    
    expect(jsonSchema).toMatchObject({
      properties: { password: { "x-secret": true } },
    });
  });
});
```

## Inline validation errors

`DynamicForm` shows each validation problem under the field it is about. A form
that was just opened shows none; a field shows its problem once the person
changed and left it, and every field does after a save attempt.

| Prop | Type | Purpose |
| --- | --- | --- |
| `onDefaultsFilled` | `(fill) => void` | Required. The form filled in defaults or constants the value lacked. Apply `fill` to the draft AND the saved copy, so opening a record is no change. |
| `revealAllErrors` | `boolean` | Show every problem, touched or not. Set it after a save attempt. Inside `EditorBody` the save bar does that for you. |
| `onProblemsChange` | `(problems) => void` | Every problem in the order of the fields, with the DOM id to jump to. |
| `fieldErrors` | `Record<string, string>` | Externally-supplied messages keyed by field path (dot-joined for nested object fields, e.g. `spendCap.tokenBudget`). Use it to display SERVER validation errors inline. |
| `keepExistingSecretFields` | `string[]` | EDIT mode only. The secrets whose value is already stored server-side, as the dotted paths a read returns (`password`, `auth.password`, `hooks.0.token`). A blank input there means "keep existing" and counts as valid. The form follows list items that move. |

The validity boolean reported through `onValidChange` derives from the same
per-field error map that drives the inline messages, so the state that
disables a submit button always matches what the user sees.

To map a server error onto fields, the backend attaches the structured zod
issues to the `ORPCError.data` payload under a `CONFIG_VALIDATION`
discriminator:

```typescript
import { ORPCError } from "@orpc/server";

const result = schema.safeValidate(config);
if (!result.success) {
  throw new ORPCError("BAD_REQUEST", {
    message: `Invalid config: ${result.error.message}`,
    data: {
      code: "CONFIG_VALIDATION",
      issues: result.error.issues.map((issue) => ({
        path: issue.path.filter(
          (s): s is string | number =>
            typeof s === "string" || typeof s === "number",
        ),
        message: issue.message,
      })),
    },
  });
}
```

The frontend parses that payload with the pure helpers exported from
`@checkstack/ui`. An issue that belongs to no field stays visible above the form:

```typescript
import {
  parseServerValidationData,
  deriveServerFieldErrors,
  omitKeepExistingSecrets,
} from "@checkstack/ui";

const parsed = parseServerValidationData(error.data);
if (parsed) {
  const { mapped, unmapped } = deriveServerFieldErrors({
    issues: parsed.issues,
    schema,
  });
  // `mapped` -> DynamicForm `fieldErrors`; show `unmapped` in a `FormError`.
}
```

On edit, leave blank stored secrets out before submit. Pass the list your read
returned (`storedSecretFields`), never every secret of the schema: an optional
secret that was never set must not look stored.

```typescript
const config = omitKeepExistingSecrets({
  schema,
  value: formConfig,
  keepExistingSecretFields: view.storedSecretFields,
});
```
