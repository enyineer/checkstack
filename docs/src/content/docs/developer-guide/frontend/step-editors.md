---
title: "Step editors"
description: "Build an ordered step editor (HTTP flow, browser steps) from the shared step list, type picker, panel, badge and variables components, and plug it into a config form as a field editor."
---

A step editor edits an ordered list of steps: the actions of an automation, the requests of an HTTP flow, the clicks of a browser check. `@checkstack/ui` ships the generic pieces, so every step editor reorders, adds, tests and completes templates the same way, and works with a keyboard and on a phone. The pieces know nothing about automations or health checks: you pass step data and render props.

## The pieces

| Piece | What it does |
| --- | --- |
| `useStepList` + `StepList` | Sortable list with stable keys, drag, keyboard drag, Move up / Move down, duplicate, delete and screen reader announcements. |
| `StepTypePicker` | Searchable, tabbed dialog (an ARIA listbox) to choose which step type to add. |
| `StepPanelProvider`, `StepPanelLayout`, `useStepPanelItem`, `StepPanelPortal` | Detail panel: docked on wide screens, bottom sheet on narrow ones, drill-down for nested steps. |
| `StepTestDrawer` | Shell of a step's test UI (inputs, run buttons, result), inline or as a drawer. |
| `StepBadge` | Status, duration and variable count of the last run. |
| `StepVariablesPanel` | Variables per step with last-run values; sensitive values stay masked. |
| `stepVariableCompletionFields` | Fields for `${{ steps.<id>.<name> }}` completion. |
| `ActionCard` | The card: header, drag handle, `reorder` buttons, `trailing` badge slot, `errors`. |

## A step list

`useStepList` owns the keys and the operations; `StepList` renders. Every edit goes through `onChange` with a new array, so the value stays the single source of truth.

```tsx
import {
  ActionCard,
  StepBadge,
  StepList,
  useStepList,
} from "@checkstack/ui";

const list = useStepList<MyStep>({
  steps: value,
  onChange,
  keyPrefix: "http",
  noun: "Step",
  // Omit cloneStep to hide Duplicate. You own id rules (unique slugs).
  cloneStep: ({ step }) => ({ ...step, id: `${step.id}-copy` }),
  getLabel: ({ step }) => step.name,
});

<StepList
  list={list}
  renderStep={({ step, stepKey, dragHandleProps, reorder, onDelete, onDuplicate }) => (
    <ActionCard
      id={stepKey}
      title={step.name}
      dragHandleProps={dragHandleProps}
      reorder={reorder}
      onDelete={onDelete}
      actions={onDuplicate ? [{ label: "Duplicate", onClick: onDuplicate }] : []}
      trailing={<StepBadge status="passed" durationMs={142} variableCount={2} />}
    />
  )}
/>;
```

Keys are client-side only and follow a step across edits, deletes, reorders and undo; they are never saved. `list.append(step)` returns the key the new step renders under, so you can open its panel right away.

### Accessibility

- Drag handles are reachable with a keyboard: focus the handle, press Space, use the arrow keys, press Space to drop.
- Move up and Move down buttons are visible on every viewport. They are disabled at the edges.
- Moves are announced ("Step 3 moved to position 2 of 5.") through a polite live region and dnd-kit's own announcements.
- A card that opens a panel reports `aria-expanded` from its `selected` prop.
- With `usePerformance().isLowPower`, rows jump instead of sliding.

## Adding steps

`StepTypePicker` takes tabs of options. Filtering, grouping and the keyboard are built in; use `narrow` to filter further and `renderBeforeList` for extra controls.

```tsx
<StepTypePicker
  open={open}
  onOpenChange={setOpen}
  title="Add step"
  tabs={[
    {
      id: "http",
      label: "HTTP",
      searchPlaceholder: "Search steps",
      emptyText: "No step matches.",
      options: [
        { id: "request", label: "Request", category: "Basics", icon: "Globe", description: "Send a request" },
      ],
    },
  ]}
  onPick={(option) => openNew(list.append(makeStep(option.id)))}
/>
```

## The detail panel

Wrap the editor in `StepPanelProvider` and `StepPanelLayout`. Each row calls `useStepPanelItem` and portals its own editor body into the panel with `StepPanelPortal`, so the body keeps the row's React context. `storageKey` names the localStorage entry that remembers the panel width.

```tsx
const panel = useStepPanelItem({ itemId: `step:${stepKey}`, rowId: stepKey });
<ActionCard id={stepKey} title={title} onOpenSheet={panel.open} selected={panel.selected} />
<StepPanelPortal item={panel} title={title}>{/* the step form */}</StepPanelPortal>
```

## Test results, badges and variables

`StepTestDrawer` only lays out `inputs`, `actions` and `result`; you own the RPC. Use `variant="drawer"` to open it from a `StepBadge` (`onClick`). `StepVariablesPanel` takes `StepVariableGroup[]` (the steps and the variables they expose) and the last run's values. Mark a variable `sensitive` and its value is always masked, in the panel and in completions.

## Template completion

`createTemplateCompletionProvider` accepts a fixed array of fields or a function that is called on every request. Build the fields of the steps BEFORE the one being edited:

```tsx
const provider = createTemplateCompletionProvider({
  fields: () => stepVariableCompletionFields({ groups: earlierSteps, values: lastRunValues }),
  filters: [],
  mode: "template",
});
<TemplateValueInput value={url} onChange={setUrl} completionProvider={provider} />;
```

Typing `${{ steps.` offers `steps.<id>.<name>`. An id or name that is not a plain identifier is written as `steps["log-in"].token`. The automation editor uses the same provider with its own fields.

## Plugging a step editor into a config form

A collector config field declares a plugin field kind. The saved config stays plain JSON validated by the collector's zod schema, so GitOps, the API and AI tools are unaffected.

```ts
// my-check-common
import { z } from "zod";
import { defineFieldKind, field } from "@checkstack/common";

export const httpStepsKind = defineFieldKind({
  id: "healthcheck-http.steps",
  valueSchema: z.array(HttpStepSchema),
  fallback: "json",
});
const config = z.object({ steps: field.custom(httpStepsKind, { label: "Steps" }) });
```

```tsx
// my-check-frontend
ext.slot(FieldRendererSlot, {
  id: "field-renderer.http-steps",
  ...defineFieldRenderer({ kind: httpStepsKind, component: HttpStepsField }),
}),
```

The kind id is emitted as `x-field-kind` in the JSON Schema; this is the editor kind of the field. `DynamicForm` renders the field through `FieldRendererSlot`. The renderer receives `FieldRendererProps`, including:

- `issues`: every validation problem inside the value with a path relative to the field, for example `{ path: [2, "url"], message }`. Show each on the card at `path[0]`.
- `hostValues`: values of the hosting page, for example the strategy config.

- `onFormValuesChange`: changes several fields of the same form in ONE update. A step editor that binds a secret changes its own field and the sibling `secretEnv` mapping together; calling `onChange` and then writing the sibling separately would let the second write overwrite the first.

If no renderer is registered (the frontend plugin is absent, or its renderer threw), `DynamicForm` shows a JSON/YAML text editor for the field. It validates syntax with line and column, validates against the field's JSON Schema, lists problems with their step position, and only saves valid values.

> [!TIP]
> Storybook has a runnable example under "Components / Forms / DynamicForm / Step list field kind". It uses a fake `demo.steps` kind with a small renderer built from the pieces above.

## Reading the page's Test now

A step editor rendered inside the health-check editor can read and run the page's Test now through the form host. `useFormHost().item` carries the check item's id, why this server cannot run the check type (`unavailableReason`, from the strategy's readiness) and `test`:

```tsx
import { useFormHost } from "@checkstack/ui";

const { item } = useFormHost();
// item.test.result: the last ResultEnvelope of the whole check
// item.test.run({ configPatch: { upToStep: "sign_in", snapshot: true },
//                 strategyConfigPatch: { screenshots: "all" } })
```

`run` merges the patches over the draft for that one run only (nothing is saved) and resolves with the result, or `undefined` when the run was not possible. The browser editor reads the per-step trace, screenshots and page snapshot out of the result's captured sections (`<itemId>:stepTrace`, `<itemId>:screenshots:<label>` and `<itemId>:snapshot`).

> [!NOTE]
> Captured pictures (a `x-capture-images` field) arrive as binary `image/*` body sections. `ResultViewer` draws consecutive pictures as one strip with labels and a lightbox, so a collector needs no custom viewer for screenshots.

## Testing

Test the logic as pure functions (`moveItem`, `assignStableKeys`, `buildVariableSections`) and render `StepList` with `@testing-library/react`. In Bun, finish a text change with a keyup (see `storedSecretMarker.test.tsx`). Drag and drop needs real layout; test the Move buttons in unit tests and the drag in Storybook.
