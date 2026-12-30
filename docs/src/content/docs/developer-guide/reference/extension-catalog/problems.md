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
import { extensionScope } from "@checkstack/frontend-api";
import { ProblemActionsSlot } from "@checkstack/problems-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(ProblemActionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: ProblemActionsContext
});
```

### `problems.detail.notices`

Short notes on the problem page about what did or did not happen for this problem (e.g. why on-call was not alerted). A filler gates itself on its own contract and renders nothing when it has nothing to say.

- Export: `ProblemNoticeSlot` from `@checkstack/problems-common`
- Defined in: `core/problems-common/src/slots.ts`
- Context: `ProblemActionsContext`

Context (`ProblemActionsContext`):

```ts
problem: ProblemDetail;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { ProblemNoticeSlot } from "@checkstack/problems-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(ProblemNoticeSlot, {
  id: "<what-it-adds>",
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
import { extensionScope } from "@checkstack/frontend-api";
import { ProblemEvidenceSlot } from "@checkstack/problems-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(ProblemEvidenceSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: ProblemEvidenceContext
  metadata: { kindId }, // required fields of ProblemEvidenceMetadata
});
```

### `problems.story-links`

Resolvers of the links a problem story points at ("Where to look"). The plugin that OWNS a link namespace contributes ONE resolver for it with `defineStoryLinkResolver`; problems never imports a domain package. The page resolves all of a story's links in one batched pass per namespace (current name, href, and whether the viewer may read the target; unreadable links are hidden).

- Export: `ProblemStoryLinkSlot` from `@checkstack/problems-common`
- Defined in: `core/problems-common/src/slots.ts`
- Context: `undefined`
- Metadata: `ProblemStoryLinkMetadata`

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { ProblemStoryLinkSlot } from "@checkstack/problems-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(ProblemStoryLinkSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { namespace, resolve }, // required fields of ProblemStoryLinkMetadata
});
```
