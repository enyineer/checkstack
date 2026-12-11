---
title: "Extension catalog: problems"
description: "Slots and extension points defined by the problems plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/problems-backend`, `@checkstack/problems-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `problems.detail.actions`

Actions in the problem page header, next to Follow (e.g. "Open incident" from incident-frontend). A filler gates itself on its own contract.

- Export: `ProblemActionsSlot` from `@checkstack/problems-common`
- Defined in: `core/problems-common/src/slots.ts`
- Context: `ProblemActionsContext`

Context (`ProblemActionsContext`):

```ts
problem: ProblemDetail;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { ProblemActionsSlot } from "@checkstack/problems-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(ProblemActionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: ProblemActionsContext
});
```

### `problems.evidence`

Evidence renderers on the problem page, one per kind. Do not fill it by hand: use `defineProblemEvidenceRenderer`, which types the props from the kind and parses the stored evidence first. Kinds without a renderer show their evidence as a table.

- Export: `ProblemEvidenceSlot` from `@checkstack/problems-common`
- Defined in: `core/problems-common/src/slots.ts`
- Context: `ProblemEvidenceContext`
- Metadata: `ProblemEvidenceMetadata`

Context (`ProblemEvidenceContext`):

```ts
kindId: string;
evidence: ProblemEvidence;
moment: ProblemEvidenceMoment;
```

Metadata (`ProblemEvidenceMetadata`):

```ts
kindId: string;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { ProblemEvidenceSlot } from "@checkstack/problems-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(ProblemEvidenceSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: ProblemEvidenceContext
  metadata: { /* ProblemEvidenceMetadata */ },
});
```

## Backend extension points

### `problems.kinds`

Register problem kinds, link types and mute sources.

- Export: `problemsExtensionPoint` from `@checkstack/problems-backend`
- Defined in: `core/problems-backend/src/extension-point.ts`
- Interface: `ProblemsExtensionPoint`

Interface (`ProblemsExtensionPoint`):

```ts
/** Register a kind THIS plugin owns (the kind's plugin id must match). */
register<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(kind: ProblemKind<TKey, TEvidence>, registration?: ProblemKindRegistration<TKey, TEvidence>): ProblemKindHandle<TKey, TEvidence>;
/** Register a link type THIS plugin owns. */
registerLinkType(linkType: ProblemLinkType, registration?: ProblemLinkTypeRegistration): ProblemLinkHandle;
/** Contribute a mute source (maintenance, incident suppression). */
registerMuteSource(source: ProblemMuteSource): ProblemMuteHandle;
/** The catalog contributes system deletions: problems of a deleted system (every kind with a `systemId`) are deleted with it. */
provideSystemDeletions(subscribe: (listener: (args: { systemId: string }) => Promise<void>) => void): void;
```

Usage:

```ts
import { problemsExtensionPoint } from "@checkstack/problems-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(problemsExtensionPoint).register(/* see the signature above */);
```
