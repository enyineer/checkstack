---
title: "Extension catalog: voice"
description: "Slots and extension points defined by the voice plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/voice-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `voice.flow-node-editor`

Frontend counterpart of the backend `flowNodeTypeExtensionPoint`. A plugin that contributes a node TYPE on the backend may contribute its EDITOR here; a node type without one is edited with the generic form. Declared by the voice plugin, which stays ignorant of who contributes.

- Export: `FlowNodeEditorSlot` from `@checkstack/voice-common`
- Defined in: `core/voice-common/src/flow-node-slot.ts`
- Context: `FlowNodeEditorProps`
- Metadata: `FlowNodeEditorMetadata`

Context (`FlowNodeEditorProps`):

```ts
/** The node being edited: the envelope plus the node type's configuration. */
node: TNode;
/** Replace the node (its output ports follow its configuration). */
onChange: (next: TNode) => void;
/** The language of the texts being edited. */
locale: string;
/** Prefix for DOM ids, unique per node. */
idPrefix: string;
/** The node type's catalog entry. */
info: FlowNodeTypeInfo;
```

Metadata (`FlowNodeEditorMetadata`, extends SlotOrdering):

```ts
/** The qualified node type id, e.g. `myplugin.lookup`. */
nodeTypeId: string;
/** A one-line description of the node for the card and the outline ("Says: ..."). */
summary?: (args: { node: FlowNode; locale: string }) => string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { FlowNodeEditorSlot } from "@checkstack/voice-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(FlowNodeEditorSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: FlowNodeEditorProps
  metadata: { nodeTypeId }, // required fields of FlowNodeEditorMetadata
});
```
