---
title: "Extension catalog: healthcheck"
description: "Slots and extension points defined by the healthcheck plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/healthcheck-common`, `@checkstack/healthcheck-frontend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `healthcheck.assignment.ide.node`

Extension slot for adding per-assignment items to the check editor's Assignment section (one slot mount per assigned system). The context keeps the historic `(systemId, configurationId)` pair; `selectedNode` / `onSelectNode` are ADAPTED per system - an extension sees its own node ids unchanged (e.g. `anomaly:<configId>`), while the editor namespaces them by system so identical extension ids under different systems don't collide. See `components/assignments/assignment-node.logic.ts`.

- Export: `AssignmentIDENodeSlot` from `@checkstack/healthcheck-frontend`
- Defined in: `core/healthcheck-frontend/src/slots.tsx`
- Context: `AssignmentIDEContext`

Context (`AssignmentIDEContext`):

```ts
systemId: string;
configurationId: string;
selectedNode: string | undefined;
onSelectNode: (nodeId: string) => void;
isLocked?: boolean;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { AssignmentIDENodeSlot } from "@checkstack/healthcheck-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(AssignmentIDENodeSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: AssignmentIDEContext
});
```

### `healthcheck.assignment.ide.panel`

Panel counterpart of `AssignmentIDENodeSlot`: rendered when a per-system extension node is selected, with the same adapted context.

- Export: `AssignmentIDEPanelSlot` from `@checkstack/healthcheck-frontend`
- Defined in: `core/healthcheck-frontend/src/slots.tsx`
- Context: `AssignmentIDEContext`

Context (`AssignmentIDEContext`):

```ts
systemId: string;
configurationId: string;
selectedNode: string | undefined;
onSelectNode: (nodeId: string) => void;
isLocked?: boolean;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { AssignmentIDEPanelSlot } from "@checkstack/healthcheck-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(AssignmentIDEPanelSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: AssignmentIDEContext
});
```

### `healthcheck.config.ide.node`

Extension slot for adding items to the Health Check Configuration IDE tree

- Export: `HealthCheckConfigIDENodeSlot` from `@checkstack/healthcheck-frontend`
- Defined in: `core/healthcheck-frontend/src/slots.tsx`
- Context: `HealthCheckConfigIDEContext`

Context (`HealthCheckConfigIDEContext`):

```ts
configurationId: string;
strategyId: string;
selectedNode: string | undefined;
onSelectNode: (nodeId: string) => void;
isLocked?: boolean;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { HealthCheckConfigIDENodeSlot } from "@checkstack/healthcheck-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HealthCheckConfigIDENodeSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: HealthCheckConfigIDEContext
});
```

### `healthcheck.config.ide.panel`

Extension slot for rendering the panel of a Health Check Configuration IDE item

- Export: `HealthCheckConfigIDEPanelSlot` from `@checkstack/healthcheck-frontend`
- Defined in: `core/healthcheck-frontend/src/slots.tsx`
- Context: `HealthCheckConfigIDEContext`

Context (`HealthCheckConfigIDEContext`):

```ts
configurationId: string;
strategyId: string;
selectedNode: string | undefined;
onSelectNode: (nodeId: string) => void;
isLocked?: boolean;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { HealthCheckConfigIDEPanelSlot } from "@checkstack/healthcheck-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HealthCheckConfigIDEPanelSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: HealthCheckConfigIDEContext
});
```

### `healthcheck.diagram`

Extension slot for custom health check diagrams. Strategy plugins can contribute their own visualizations for check results.

- Export: `HealthCheckDiagramSlot` from `@checkstack/healthcheck-frontend`
- Defined in: `core/healthcheck-frontend/src/slots.tsx`
- Context: `HealthCheckDiagramSlotContext`

Context (`HealthCheckDiagramSlotContext`):

```ts
systemId: string;
configurationId: string;
strategyId: string;
buckets: TypedAggregatedBucket<TAggregatedResult>[];
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { HealthCheckDiagramSlot } from "@checkstack/healthcheck-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HealthCheckDiagramSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: HealthCheckDiagramSlotContext
});
```

### `healthcheck.editor.config-options-resolver`

Contribution point for health-check-editor dropdown resolvers.

- Export: `HealthCheckConfigOptionsResolverSlot` from `@checkstack/healthcheck-frontend`
- Defined in: `core/healthcheck-frontend/src/components/editor/options-resolvers/slot.ts`
- Context: `undefined`
- Metadata: `ConfigOptionsResolverMetadata`

Metadata (`ConfigOptionsResolverMetadata`):

```ts
/** The (unqualified) strategy id whose config/collector forms these resolvers serve, e.g. `"logstream"`. The editor only invokes factories whose `strategyId` matches the strategy being edited. */
strategyId: string;
/** Builds the resolver map from the editor's generic context. */
buildResolvers: ConfigOptionsResolverFactory;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { HealthCheckConfigOptionsResolverSlot } from "@checkstack/healthcheck-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HealthCheckConfigOptionsResolverSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* ConfigOptionsResolverMetadata */ },
});
```

### `plugin.healthcheck.config-details`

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
import { createSlotExtension } from "@checkstack/frontend-api";
import { HealthCheckConfigDetailsSlot } from "@checkstack/healthcheck-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HealthCheckConfigDetailsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: { configurationId: string; }
});
```

### `plugin.healthcheck.result-viewer`

Custom per-collector result viewers. A collector names a viewer kind on its result contract; the runs viewer and Test now render that collector's result with the HIGHEST-RANKED filler for the kind, then fall back to the generic `ResultViewer`, then Raw. Fillers must handle partial data (parse `value` with the kind's schema) and render on an opaque surface.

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

Metadata (`ResultViewerSlotMetadata`):

```ts
/** The `ResultViewerKind` id this filler renders (e.g. "tlsCertificateChain"). */
viewerKind: string;
/** Higher wins when several fillers render the same kind (default 0). */
rank?: number;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { ResultViewerSlot } from "@checkstack/healthcheck-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(ResultViewerSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: ResultViewerSlotContext
  metadata: { /* ResultViewerSlotMetadata */ },
});
```

### `plugin.healthcheck.run-detail-extras`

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
import { createSlotExtension } from "@checkstack/frontend-api";
import { RunDetailExtrasSlot } from "@checkstack/healthcheck-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(RunDetailExtrasSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```
