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

`useStepList` owns the keys and the operations; `StepList` renders. Every edit goes through `onStepsChange` with a new array, so the value stays the single source of truth.

```tsx
import {
  ActionCard,
  StepBadge,
  StepList,
  useStepList,
} from "@checkstack/ui";

const list = useStepList<MyStep>({
  steps: value,
  onStepsChange: onChange,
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
return (
  <>
    <ActionCard id={stepKey} title={title} onOpenSheet={panel.open} selected={panel.selected} />
    <StepPanelPortal item={panel} title={title}>{/* ... the step form */}</StepPanelPortal>
  </>
);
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
<TemplateValueInput value={url} onValueChange={setUrl} completionProvider={provider} />;
```

Typing `${{ steps.` offers `steps.<id>.<name>`. An id or name that is not a plain identifier is written as `steps["log-in"].token`. The automation editor uses the same provider with its own fields.

## Plugging a step editor into a config form

A collector config field declares a plugin field kind. The saved config stays plain JSON validated by the collector's zod schema, so GitOps, the API and AI tools are unaffected.

```ts
// my-check-common
import { z } from "zod";
import { defineFieldKind, field } from "@checkstack/common";

export const httpStepsKind = defineFieldKind({
  plugin: pluginMetadata,
  id: "steps",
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

- `issues`: every validation problem inside the value with a path relative to the field, for example `{ path: [2, "url"], message }`. Show each on the card at `path[0]`: the form itself only shows a problem of the whole field. The list is empty until the form shows problems.
- `hostValues`: values of the hosting page, for example the strategy config.
- `secretNames`: the stored secrets the user may reference (empty when the host does not know them).
- `reportIssues(issues)`: tell the form about problems only the renderer can see (a reference to a step that does not run before, a duplicate id). While the list is not empty the form is invalid: `onValidChange` reports false and the page's Save is blocked, like any other field error. Paths are relative to the field. Its identity is stable, so it can sit in an effect's dependencies; it ignores a repeat, and you call it with `[]` when the renderer unmounts.
- `completionProvider`: the host form's template completion (`environment.*`, `check.*`, ...), when the page has one. Offer it in your template inputs next to your own fields.
- `onFormChange({ patch })`: replaces the field AND its siblings in one update. A renderer that keeps a sibling field in step with its own (the HTTP flow editor writes `secretEnv` together with `steps`) must use it, not `onChange` followed by a write to the sibling: the second call would read stale values and drop the first edit.

If no renderer is registered (the frontend plugin is absent, or its renderer threw), `DynamicForm` shows a JSON/YAML text editor for the field. It validates syntax with line and column, validates against the field's JSON Schema, lists problems with their step position, and only saves valid values.

## Inside the health check editor

A step editor that lives in a collector's config form gets more from the health check editor, through `useCollectorEditorHost()` in `@checkstack/healthcheck-common` (a peer domain plugin may not import `@checkstack/healthcheck-frontend`):

- `entryId`: the id of the check item the field belongs to (a run's captures are keyed by it).
- `unavailableReason`: set when this server cannot run the item's check type (the strategy's readiness reason).
- `test`: Test now for this check item. `run(args)` runs the draft and resolves with the result (see below), `result` is the last test's result of the whole check, `values` the item's own values of it (read the collector's own fields, for example the HTTP flow's `trace`), `stale` says the draft changed since, and `running`, `error`, `canRun` and `disabledReason` describe the run.
- `RuleEditor`: the editor's rule rows. Pass `flat` for a list of plain rules (a step's assertions), `sample` to show each rule's verdict against the last run.

The host is `undefined` outside the editor (a story, another form), so an editor must work without it.

```tsx
// Block Save while the flow has a problem the schema cannot express.
useEffect(() => {
  reportIssues?.(validateFlowSteps({ steps }));
}, [reportIssues, steps]);
useEffect(() => () => reportIssues?.([]), [reportIssues]);
```

```tsx
const host = useCollectorEditorHost();
void host?.test.run({ upToStepId: step.id });
const RuleEditor = host?.RuleEditor;
```

`StepPanelLayout` takes `dockMinWidth` for an editor nested in a page that already has columns: it docks the panel only when the layout itself is that wide, and shows the bottom sheet otherwise.

The HTTP flow editor (`@checkstack/healthcheck-http-frontend`) is the reference: `HttpStepsField` builds on `useStepList`, `StepList`, `StepTypePicker`, `StepPanelPortal`, `StepBadge`, `StepTestDrawer` and `StepVariablesPanel`.

> [!TIP]
> Storybook has a runnable example under "Components / Forms / DynamicForm / Step list field kind". It uses a fake `demo.steps` kind with a small renderer built from the pieces above. The real HTTP flow editor is under "Health checks / HTTP flow steps".

## Picking a secret

Use `SecretPicker` from `@checkstack/secrets-frontend` wherever a step editor lets the user choose a stored secret, not a native datalist or a hand-built popover. It searches the names you pass (`secretNames`), and ends with "New secret..." when the caller may create secrets: a global manager creates an un-owned secret, a caller who may create only through a team grant must pick the owning team (the shared `TeamOwnershipPicker`), and the name of the new secret is handed back like a picked one.

```tsx
import { SecretPicker } from "@checkstack/secrets-frontend";

<SecretPicker
  variant="field"
  label="Secret"
  value={binding.secretName}
  secretNames={secretNames}
  onPick={(secretName) => onChange({ ...binding, secretName })}
/>
```

`variant="icon"` is the key button used to insert a reference into a field. Template completion for `${{ steps.<id>.<name> }}` and `${{ env.<NAME> }}` is shared too: `createFlowCompletionProvider` in `@checkstack/ui` merges the host form's completion (`completionProvider`) with the flow's own.

## Running the page's Test now with a patch

`host.test.run` takes one optional argument that shapes THAT run only (nothing is saved):

```tsx
const host = useCollectorEditorHost();
// Cut a multi-step item after one step (the server stops there).
await host?.test.run({ upToStepId: step.id });
// Merge a patch over this item's config and over the strategy config for one run.
const result = await host?.test.run({
  configPatch: { upToStep: "sign_in", snapshot: true },
  strategyConfigPatch: { screenshots: "all" },
});
```

`run` resolves with the result, or `undefined` when the run was not possible or failed. The browser editor reads the per-step trace, screenshots and page snapshot out of the result's captured sections (`<itemId>:stepTrace`, `<itemId>:screenshots:<label>` and `<itemId>:snapshot`).

> [!NOTE]
> Captured pictures (a `x-capture-images` field) arrive as binary `image/*` body sections. `ResultViewer` draws consecutive pictures as one strip with labels and a lightbox, so a collector needs no custom viewer for screenshots.

## Testing

Test the logic as pure functions (`moveItem`, `assignStableKeys`, `buildVariableSections`) and render `StepList` with `@testing-library/react`. In Bun, finish a text change with a keyup (see `storedSecretMarker.test.tsx`). Drag and drop needs real layout; test the Move buttons in unit tests and the drag in Storybook.
