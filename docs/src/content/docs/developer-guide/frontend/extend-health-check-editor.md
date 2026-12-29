---
title: "Extend the health check editor"
description: "Contribute a field renderer, a pickable result viewer and editor sections to the health check editor from your own plugin."
---

The health check editor is built from slots, so a plugin can add to it without touching `healthcheck-frontend`. This page walks through one plugin, `acme`, that ships a queue health check and contributes four things: a custom field in its check item form (`FieldRendererSlot`), a custom view of its result that works in **Test now** pick mode (`ResultViewerSlot`), a check-level section (`HealthCheckEditorSectionSlot`) and a per-system section (`AssignmentSettingsSectionSlot`).

The general mechanics of fields are in [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/) and of result views in [Result viewer](/checkstack/developer-guide/frontend/result-viewer/). This page shows how they meet in the editor.

## Where each slot renders

| Slot | Package | Renders in the editor | Context |
| --- | --- | --- | --- |
| `FieldRendererSlot` | `@checkstack/frontend-api` | Every form field of your custom kind: strategy config, check item config, any other `SchemaForm` / `DynamicForm` | `FieldRendererProps<T>` |
| `ResultViewerSlot` | `@checkstack/healthcheck-common` | Your collector's result in **Test now** and in the run viewer, above the standard sections | `ResultViewerSlotContext` |
| `HealthCheckEditorSectionSlot` | `@checkstack/healthcheck-common` | The check's **More** area (check level) | `{ configurationId?, strategyId, readOnly, registerPart }` |
| `AssignmentSettingsSectionSlot` | `@checkstack/healthcheck-common` | The per-system settings sheet of a saved check | `{ configurationId, systemId, readOnly, registerPart }` |

## Step 1: a custom field in the check item form

Define the field kind once in `acme-common`, next to the collector config schema, so the backend, the AI dry run and the editor validate the same value:

```ts
// plugins/acme-common/src/fields.ts
import { defineFieldKind, field } from "@checkstack/common";
import { z } from "zod";

export const queueSelectorKind = defineFieldKind({
  plugin: pluginMetadata,
  id: "queue-selector",
  valueSchema: z.object({ vhost: z.string(), queue: z.string() }),
  // Rendered when no renderer is registered or the renderer throws.
  fallback: "json",
});

export const queueDepthConfigSchema = z.object({
  queue: field.custom(queueSelectorKind, { label: "Queue" }),
});
```

Contribute the renderer from `acme-frontend`. `defineFieldRenderer` types `value` and `onChange` from the kind, so the renderer cannot emit a shape the backend rejects:

```tsx
// plugins/acme-frontend/src/QueueSelectorField.tsx
import type { FieldRendererProps } from "@checkstack/frontend-api";
import { Input } from "@checkstack/ui";

type QueueRef = { vhost: string; queue: string };

export function QueueSelectorField({
  id,
  value,
  onChange,
  invalid,
  errorId,
  disabled,
  hostValues,
}: FieldRendererProps<QueueRef>) {
  // `hostValues` is the strategy config the editor hosts the item form in,
  // e.g. the broker URL chosen at check level.
  const vhost = value?.vhost ?? "/";
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        aria-invalid={invalid}
        aria-describedby={errorId}
        disabled={disabled}
        value={value?.queue ?? ""}
        placeholder={typeof hostValues.brokerUrl === "string" ? "orders" : "Set a broker first"}
        onChange={(event) => onChange({ vhost, queue: event.target.value })}
      />
    </div>
  );
}
```

```tsx
// plugins/acme-frontend/src/index.tsx
import { FieldRendererSlot, defineFieldRenderer } from "@checkstack/frontend-api";
import { queueSelectorKind } from "@acme/acme-common";
import { QueueSelectorField } from "./QueueSelectorField";

ext.slot(FieldRendererSlot, {
  id: "field-renderer.acme-queue-selector",
  ...defineFieldRenderer({ kind: queueSelectorKind, component: QueueSelectorField }),
}),
```

Keep a renderer cheap: the editor renders one form per check item, and a renderer that fetches should call a procedure with `instanceAccess: { by: "type" }` so team-scoped managers get data too.

## Step 2: a custom result view that works in pick mode

Declare a viewer kind in `acme-common`, typed with the result fields it reads, and name it on the collector's result contract. A collector whose result lacks those fields cannot pick the kind (compile error):

```ts
// plugins/acme-common/src/viewers.ts
import { defineResultViewerKind } from "@checkstack/common";

export const queueDepthViewer = defineResultViewerKind<{
  depth: number;
  consumers: number;
}>({ plugin: pluginMetadata, id: "queueDepth" });
```

```ts
// plugins/acme-backend/src/queue-depth-collector.ts
import { defineCollectorResult } from "@checkstack/common";
import { healthResultNumber, healthResultSchema } from "@checkstack/healthcheck-common";
import { queueDepthViewer } from "@acme/acme-common";

const queueDepthResultSchema = healthResultSchema({
  depth: healthResultNumber({ "x-chart-type": "line", "x-chart-label": "Queue depth", "x-anomaly-enabled": false }),
  consumers: healthResultNumber({ "x-chart-type": "line", "x-chart-label": "Consumers", "x-anomaly-enabled": false }),
});

export const queueDepthResultContract = defineCollectorResult({
  schema: queueDepthResultSchema,
  assertable: {
    depth: { label: "Queue depth", symptom: "had too many waiting messages", kind: "number" },
    consumers: { label: "Consumers", symptom: "had too few consumers", kind: "number" },
  },
  viewer: queueDepthViewer,
  defaults: [{ field: "consumers", operator: "greaterThan", value: 0, expectedType: "number" }],
});
```

The filler receives one collector's stored result as `value`. In **Test now** the editor passes `mode: "pick"` and an `onPick`; call it with the collector entry id as `sectionId` and `$.<field>` as `path`, and the editor turns the click into a rule on that field. `failingPaths` lists the values a rule failed on, so mark them:

```tsx
// plugins/acme-frontend/src/QueueDepthViewer.tsx
import { z } from "zod";
import type { ResultViewerSlotContext } from "@checkstack/healthcheck-common";
import { cn } from "@checkstack/ui";

const QueueDepthSchema = z.object({ depth: z.number(), consumers: z.number() });

function Metric({
  context,
  field,
  label,
  value,
}: {
  context: ResultViewerSlotContext;
  field: string;
  label: string;
  value: number;
}) {
  const path = `$.${field}`;
  const failing = context.failingPaths.includes(path);
  const text = `${label}: ${value}`;
  const className = cn("rounded-sm px-1 font-mono", failing && "text-status-down-text ring-1 ring-status-down");
  if (context.mode !== "pick" || !context.onPick) {
    return <span className={className}>{text}</span>;
  }
  const onPick = context.onPick;
  return (
    <button
      type="button"
      className={cn(className, "underline decoration-dotted")}
      aria-label={`Add rule for ${label}, value ${value}`}
      onClick={() => onPick({ sectionId: context.entryId, path, value, label })}
    >
      {text}
    </button>
  );
}

export default function QueueDepthViewer(context: ResultViewerSlotContext) {
  // Stored results are dynamic data: parse, and return null on a shape that
  // does not fit so the editor falls back to the standard view.
  const parsed = QueueDepthSchema.safeParse(context.value);
  if (!parsed.success) return null;
  return (
    <div className="flex gap-4 rounded-md border border-border bg-card p-3">
      <Metric context={context} field="depth" label="Queue depth" value={parsed.data.depth} />
      <Metric context={context} field="consumers" label="Consumers" value={parsed.data.consumers} />
    </div>
  );
}
```

```tsx
// plugins/acme-frontend/src/index.tsx
import { ResultViewerSlot } from "@checkstack/healthcheck-common";
import { queueDepthViewer } from "@acme/acme-common";

ext.slot(ResultViewerSlot, {
  id: "result-viewer.acme-queue-depth",
  metadata: { viewerKind: queueDepthViewer.id, precedence: 0 },
  // Lazy: loads only when a result of this kind is shown.
  load: () => import("./QueueDepthViewer"),
}),
```

The view renders above the standard sections, never instead of them, and the **Raw** toggle always shows the standard view. A filler that throws falls back to the standard view. The highest `precedence` wins when several plugins render the same kind.

## Step 3: editor sections that save with the page

The editor has one Save. A section never renders its own Save button: it registers a **part** with `registerPart` while it holds unsaved changes, and the page saves the check first, then every registered part, and lists the outcome per part ("Queue alerts: saved", or a failure with Retry). `useEditorPartRegistration` from `@checkstack/healthcheck-common` handles registering and unregistering:

```tsx
// plugins/acme-frontend/src/QueueAlertsSection.tsx
import {
  QueryErrorState,
  SectionHeader,
  Skeleton,
  Toggle,
  useEditorForm,
} from "@checkstack/ui";
import {
  useEditorPartRegistration,
  type HealthCheckEditorSectionContext,
} from "@checkstack/healthcheck-common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AcmeApi } from "@acme/acme-common";

export default function QueueAlertsSection({
  configurationId,
  strategyId,
  readOnly,
  registerPart,
}: HealthCheckEditorSectionContext) {
  const client = usePluginClient(AcmeApi);
  // `gcTime: 0`: the form is filled once from this read, so never from an old copy.
  const stored = client.getQueueAlerts.useGatedQuery(
    { configurationId: configurationId ?? "" },
    { gcTime: 0, keepOnError: true, enabled: configurationId !== undefined },
  );
  const editor = useEditorForm({
    data: readyData(stored),
    key: () => configurationId,
    toForm: (record: { enabled: boolean }) => ({ enabled: record.enabled }),
    initial: { enabled: false },
  });
  const save = client.setQueueAlerts.useGatedMutation({ gateInput: { configurationId } });
  const locked = readOnly || (configurationId !== undefined && !save.allowed);

  useEditorPartRegistration({
    registerPart,
    id: "acme.queue-alerts",
    label: "Queue alerts",
    dirty: editor.dirty && !locked,
    // In create mode this runs after the check was created, with its new id.
    save: async ({ configurationId: savedId }) => {
      await save.mutateAsync({ configurationId: savedId, enabled: editor.form.enabled });
      editor.markSaved();
    },
  });

  // Only meaningful for this plugin's own check type, and for who may read it.
  if (strategyId !== "acme.queue" || stored.state === "denied") return null;
  if (stored.state === "error") {
    return <QueryErrorState error={stored.error} resource="queue alerts" onRetry={stored.refetch} />;
  }
  if (configurationId !== undefined && stored.state === "loading") return <Skeleton variant="row" />;

  return (
    <section className="space-y-2 rounded-md border border-border bg-card p-3">
      <SectionHeader title="Queue alerts" />
      <Toggle
        ariaLabel="Alert on queue depth"
        checked={editor.form.enabled}
        disabled={locked}
        onCheckedChange={(enabled) => editor.patch({ enabled })}
      />
      {configurationId === undefined && (
        <p className="text-xs text-muted-foreground">Saved together with the new check.</p>
      )}
    </section>
  );
}
```

```tsx
// plugins/acme-frontend/src/index.tsx
import {
  AssignmentSettingsSectionSlot,
  HealthCheckEditorSectionSlot,
} from "@checkstack/healthcheck-common";

ext.slot(HealthCheckEditorSectionSlot, {
  id: "editor.acme-queue-alerts",
  load: () => import("./QueueAlertsSection"),
}),
ext.slot(AssignmentSettingsSectionSlot, {
  id: "editor.acme-queue-exceptions",
  load: () => import("./QueueExceptionsSection"),
}),
```

`AssignmentSettingsSectionSlot` works the same way with `{ configurationId, systemId, readOnly, registerPart }`. It renders only for a saved check, inside the per-system settings sheet, and its part saves with the page's Save too. The anomaly plugin's "Anomaly defaults" and "Anomaly exceptions" sections are the reference implementation (`core/anomaly-frontend/src/components/AnomalyDefaultsSection.tsx`).

Rules for sections:

- Respect `readOnly`: the caller cannot change the check (no access, or a GitOps lock). Render values, disable inputs, and report `dirty: false`.
- Throw from `save` to report a failure; the page keeps the part staged and offers "Try again". Do not show your own error toast.
- Give every container its own opaque surface (`bg-card`), and gate any query with `enabled` on what the section needs (for example a saved `configurationId`).
- A section is mounted for every check type: return `null` when it does not apply.

## Test it

Render one contribution with the context the editor would give it. Prove that the stored value shows:

```tsx
import "@checkstack/test-utils-frontend/setup";
import { expect, it } from "bun:test";
import { mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { AcmeApi } from "@acme/acme-common";
import QueueAlertsSection from "./QueueAlertsSection";
import acmePlugin from "./index";

it("shows the stored value", async () => {
  const view = await renderPlugin({
    plugin: acmePlugin,
    ui: (
      <QueueAlertsSection
        configurationId="c1"
        strategyId="acme.queue"
        readOnly={false}
        registerPart={() => () => {}}
      />
    ),
    apis: [mockApi(AcmeApi, { getQueueAlerts: async () => ({ enabled: true }) })],
  });
  const toggle = await view.findByLabelText("Alert on queue depth");
  expect(toggle.getAttribute("aria-checked")).toBe("true");
});
```

## AI parity

A field kind or result viewer is UI only. Whatever it edits must still be describable as data for agents: the field kind's `valueSchema` is what `healthcheck.propose` validates, and an editor section's procedure needs `meta.ai` like any other. See [Registering tools](/checkstack/developer-guide/ai/registering-tools/).
