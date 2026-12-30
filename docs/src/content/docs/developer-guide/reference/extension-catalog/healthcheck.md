---
title: "Extension catalog: healthcheck"
description: "Slots and extension points defined by the healthcheck plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/healthcheck-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `healthcheck.config-details`

Slot for read-only metadata on a health-check configuration's detail/history view. Use for quiet, contextual facts about the configuration — e.g. auth-frontend contributes a "who can change this" access indicator. Extensions receive the configuration id.

- Export: `HealthCheckConfigDetailsSlot` from `@checkstack/healthcheck-common`
- Defined in: `core/healthcheck-common/src/slots.ts`
- Context: `{ configurationId: string; }`

Context:

```ts
configurationId: string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { HealthCheckConfigDetailsSlot } from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(HealthCheckConfigDetailsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: { configurationId: string; }
});
```

### `healthcheck.diagram`

Extension slot for custom health check diagrams. Strategy plugins can contribute their own visualizations for check results.

- Export: `HealthCheckDiagramSlot` from `@checkstack/healthcheck-common`
- Defined in: `core/healthcheck-common/src/diagram-slot.tsx`
- Context: `HealthCheckDiagramSlotContext`

Context (`HealthCheckDiagramSlotContext`):

```ts
systemId: string;
configurationId: string;
strategyId: string;
/** The environment the buckets are of: `null` = the runs without one, `undefined` = every environment. */
environmentId?: string | null;
buckets: TypedAggregatedBucket<TAggregatedResult>[];
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { HealthCheckDiagramSlot } from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(HealthCheckDiagramSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: HealthCheckDiagramSlotContext
});
```

### `healthcheck.editor.assignment-section`

A titled section a plugin adds to the per-system settings sheet of the check editor (e.g. "Anomaly exceptions"). Rendered only for a saved check. Saves through `registerPart`, together with the page's one Save.

- Export: `AssignmentSettingsSectionSlot` from `@checkstack/healthcheck-common`
- Defined in: `core/healthcheck-common/src/editor-slots.ts`
- Context: `AssignmentSettingsSectionContext`

Context (`AssignmentSettingsSectionContext`):

```ts
configurationId: string;
systemId: string;
/** The caller cannot change this system's assignment. */
readOnly: boolean;
registerPart: RegisterEditorPart;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { AssignmentSettingsSectionSlot } from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(AssignmentSettingsSectionSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: AssignmentSettingsSectionContext
});
```

### `healthcheck.editor.section`

A titled section a plugin adds to the check editor's "More" area (check level, e.g. "Anomaly defaults"). The filler renders its own title and content and saves through `registerPart` - never with its own Save button.

- Export: `HealthCheckEditorSectionSlot` from `@checkstack/healthcheck-common`
- Defined in: `core/healthcheck-common/src/editor-slots.ts`
- Context: `HealthCheckEditorSectionContext`

Context (`HealthCheckEditorSectionContext`):

```ts
/** The check being edited; `undefined` while creating a new check. */
configurationId?: string;
strategyId: string;
/** The caller cannot change the check (no access or a GitOps lock). */
readOnly: boolean;
registerPart: RegisterEditorPart;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { HealthCheckEditorSectionSlot } from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(HealthCheckEditorSectionSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: HealthCheckEditorSectionContext
});
```

### `healthcheck.result-viewer`

Custom per-collector result viewers. A collector names a viewer kind on its result contract; the runs viewer and Test now render that collector's result with the HIGHEST-`precedence` filler for the kind, then fall back to the generic `ResultViewer`, then Raw. Fillers must handle partial data (parse `value` with the kind's schema) and render on an opaque surface.

- Export: `ResultViewerSlot` from `@checkstack/healthcheck-common`
- Defined in: `core/healthcheck-common/src/slots.ts`
- Context: `ResultViewerSlotContext`
- Metadata: `ResultViewerSlotMetadata`

Context (`ResultViewerSlotContext`):

```ts
/** Collector entry id (also the envelope section id of its result). */
entryId: string;
/** Collector display name. */
label: string;
/** The stored result fields (no `_` annotations). Parse before reading. */
value: Record<string, unknown>;
/** `inspect` reads; `pick` turns values into "add rule" buttons. */
mode: "inspect" | "pick";
/** Pick mode: called with the path (`$.<field>`) and value of a click. */
onPick?: (pick: { sectionId: string; path: string; value: unknown; label?: string }) => void;
/** Paths (`$.<field>`) a failing rule points at, for marking. */
failingPaths: ReadonlyArray<string>;
```

Metadata (`ResultViewerSlotMetadata`, extends SlotOrdering):

```ts
/** The `ResultViewerKind` id this filler renders (e.g. "healthcheck.tlsCertificateChain"). */
viewerKind: string;
/** OVERRIDE strength: the HIGHER `precedence` wins when several fillers render the same kind (default 0). A plugin outranks a built-in viewer with a higher one. */
precedence?: number;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { ResultViewerSlot } from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(ResultViewerSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: ResultViewerSlotContext
  metadata: { viewerKind }, // required fields of ResultViewerSlotMetadata
});
```

### `healthcheck.run-detail-extras`

Slot on the run detail panel (single-run view) for other plugins to add per-run actions or context - e.g. tracestream-frontend contributes a "View trace" jump when a collector recorded a `traceId` for the run (use `extractRunTraceIds` from this package to read them). Fillers MUST self-hide (render null) when they have nothing to offer for the run; the host mounts every filler for every run.

- Export: `RunDetailExtrasSlot` from `@checkstack/healthcheck-common`
- Defined in: `core/healthcheck-common/src/slots.ts`
- Context: `{ /** The run shown in the detail panel (already loaded by the host). */ run: HealthCheckRun; }`

Context:

```ts
/** The run shown in the detail panel (already loaded by the host). */
run: HealthCheckRun;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { RunDetailExtrasSlot } from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(RunDetailExtrasSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```
