---
title: "Extension catalog: problems"
description: "Slots and extension points defined by the problems plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/problems-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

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

Metadata (`ProblemEvidenceMetadata`, extends SlotOrdering):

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
