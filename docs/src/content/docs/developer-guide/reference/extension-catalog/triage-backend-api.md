---
title: "Extension catalog: triage-backend-api"
description: "Slots and extension points defined by the triage-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/triage-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `triage.acknowledge`

The handle a domain plugin uses to acknowledge on Home for a user, so it needs no host-level impersonation service. Available once triage has initialized (use it from a handler or `afterPluginsReady`).

- Export: `triageAcknowledgeExtensionPoint` from `@checkstack/triage-backend-api`
- Defined in: `core/triage-backend-api/src/extension-points.ts`
- Interface: `TriageAcknowledgeExtensionPoint`

Interface (`TriageAcknowledgeExtensionPoint`):

```ts
acknowledgeAs(args: { userId: string; systemId: string; note?: string; }): Promise<void>;
```

Usage:

```ts
import { triageAcknowledgeExtensionPoint } from "@checkstack/triage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageAcknowledgeExtensionPoint).acknowledgeAs(/* args: { userId: string; systemId: string; note?: string; } */);
```

### `triage.coverageGap`

Contribute a coverage gap to Home ("without owner", "without checks"). Registration is buffered, so load order does not matter.

- Export: `triageCoverageGapExtensionPoint` from `@checkstack/triage-backend-api`
- Defined in: `core/triage-backend-api/src/extension-points.ts`
- Interface: `TriageCoverageGapExtensionPoint`

Interface (`TriageCoverageGapExtensionPoint`):

```ts
register(gap: TriageCoverageGap): void;
```

Usage:

```ts
import { triageCoverageGapExtensionPoint } from "@checkstack/triage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageCoverageGapExtensionPoint).register(/* gap: TriageCoverageGap */);
```

### `triage.issues`

Contribute a source of current issues to triage, read for all systems and gated per source.

- Export: `triageIssuesExtensionPoint` from `@checkstack/triage-backend-api`
- Defined in: `core/triage-backend-api/src/extension-points.ts`
- Interface: `TriageIssuesExtensionPoint`

Interface (`TriageIssuesExtensionPoint`):

```ts
register(source: TriageIssueSource): void;
```

Usage:

```ts
import { triageIssuesExtensionPoint } from "@checkstack/triage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageIssuesExtensionPoint).register(/* source: TriageIssueSource */);
```

### `triage.responders`

Supply the person handling each system's open problems, shown next to the owner team on Home.

- Export: `triageResponderExtensionPoint` from `@checkstack/triage-backend-api`
- Defined in: `core/triage-backend-api/src/extension-points.ts`
- Interface: `TriageResponderExtensionPoint`

Interface (`TriageResponderExtensionPoint`):

```ts
register(provider: TriageResponderProvider): void;
```

Usage:

```ts
import { triageResponderExtensionPoint } from "@checkstack/triage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageResponderExtensionPoint).register(/* provider: TriageResponderProvider */);
```

### `triage.scope`

Contribute a Home scope (the switch above the issue table).

- Export: `triageScopeExtensionPoint` from `@checkstack/triage-backend-api`
- Defined in: `core/triage-backend-api/src/extension-points.ts`
- Interface: `TriageScopeExtensionPoint`

Interface (`TriageScopeExtensionPoint`):

```ts
register(provider: TriageScopeProvider): void;
```

Usage:

```ts
import { triageScopeExtensionPoint } from "@checkstack/triage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageScopeExtensionPoint).register(/* provider: TriageScopeProvider */);
```

### `triage.tasks`

Contribute a source of per-principal "My tasks" to triage.

- Export: `triageTasksExtensionPoint` from `@checkstack/triage-backend-api`
- Defined in: `core/triage-backend-api/src/extension-points.ts`
- Interface: `TriageTasksExtensionPoint`

Interface (`TriageTasksExtensionPoint`):

```ts
register(source: TriageTaskSource): void;
```

Usage:

```ts
import { triageTasksExtensionPoint } from "@checkstack/triage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageTasksExtensionPoint).register(/* source: TriageTaskSource */);
```

### `triage.timeline`

Contribute per-system status strips (run history, maintenance windows) to the triage wall screen.

- Export: `triageTimelineExtensionPoint` from `@checkstack/triage-backend-api`
- Defined in: `core/triage-backend-api/src/extension-points.ts`
- Interface: `TriageTimelineExtensionPoint`

Interface (`TriageTimelineExtensionPoint`):

```ts
register(provider: TriageTimelineProvider): void;
```

Usage:

```ts
import { triageTimelineExtensionPoint } from "@checkstack/triage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageTimelineExtensionPoint).register(/* provider: TriageTimelineProvider */);
```

### `triage.wallView`

Contribute a wall-screen view that triage can render and share through a wall link.

- Export: `triageWallViewExtensionPoint` from `@checkstack/triage-backend-api`
- Defined in: `core/triage-backend-api/src/extension-points.ts`
- Interface: `TriageWallViewExtensionPoint`

Interface (`TriageWallViewExtensionPoint`):

```ts
register(provider: TriageWallViewProvider): void;
```

Usage:

```ts
import { triageWallViewExtensionPoint } from "@checkstack/triage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageWallViewExtensionPoint).register(/* provider: TriageWallViewProvider */);
```
