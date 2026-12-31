---
title: "Form layout"
description: "Build hand-made forms so fields always line up: one control height, FormRow, FormGrid with subgrid tracks, and the guards that keep it that way."
---

Fields in a form line up only when every control has the same height and every row shares the same tracks. Checkstack makes that structural: a single height token for every single-line control, one layout component for side-by-side fields, and repo-wide guards that fail when a form is built any other way. This page shows how to build a hand-made form (a schema-driven form gets all of it from `SchemaForm`).

## One control height

Every single-line control in `@checkstack/ui` (`Input`, the `Select` trigger, `NumberInput`, `DurationInput`, `TemplateValueInput`, `SuggestInput`, `ResourcePicker`, `TimeOfDayInput`, `DateTimePicker`, `ColorPicker`) uses `controlHeight` (`h-8`). The dense variant for toolbars and filter bars is `controlSize="sm"` (`h-7`).

```tsx
import { Input, Select, SelectTrigger, SelectValue } from "@checkstack/ui";

// Same height, side by side, by construction.
<div className="flex gap-2">
  <Input value={name} onChange={(event) => setName(event.target.value)} />
  <Select value={kind} onValueChange={setKind}>
    <SelectTrigger controlSize="sm">
      <SelectValue />
    </SelectTrigger>
  </Select>
</div>
```

Never put an `h-*` class on a control: pass `controlSize="sm"` instead. A control that sets its own height is exactly how two fields end up a few pixels apart. `core/ui/src/components/controlHeight.test.tsx` renders every control and asserts it carries the shared height and no other `h-*`; add a new control to that test.

## Label and lay out with FormRow and FormGrid

`FormRow` is one labeled control: the label line, one sentence of help (`hint`), the control, then the `error`. The label line carries the star of a `required` field or the muted word of an `optional` one, so never write "(optional)" into a label, a hint or a placeholder. Longer help goes in `more`, which opens behind the "i" next to the label. Side-by-side fields go in a `FormGrid`, which collapses to one column on small screens:

```tsx
import { FormGrid, FormRow, Input, NumberInput } from "@checkstack/ui";
import { KeyRound } from "lucide-react";

<FormGrid>
  <FormRow label="Secret" icon={<KeyRound />} htmlFor="secret">
    <Input id="secret" />
  </FormRow>
  <FormRow
    label="Retries"
    htmlFor="retries"
    optional
    hint="How often a failed request is repeated. 0 turns it off."
    error={retriesError}
    errorId="retries-error"
  >
    <NumberInput id="retries" value={retries} onValueChange={setRetries} ariaDescribedBy="retries-error" />
  </FormRow>
</FormGrid>
```

How the alignment is guaranteed:

- Each `FormRow` in a `FormGrid` spans four grid tracks (label line, hint, control, error) through CSS subgrid. A hint, an icon or an error on one row makes that track taller for every row in the same row group, so the controls stay on one line.
- The label line has a fixed height, so an `icon` (rendered before the label text) can never move the control.
- `columns` is 1 to 4 (default 2). For uneven columns pass a class, for example `className="sm:grid-cols-[1fr_8rem]"`; the rows still share tracks.
- A button next to the fields (Refresh, Clear filters) goes in `FormGridAction`, which sits on the control line.
- A switch row uses `inline`, and a row that spans columns uses `className="sm:col-span-2"`.

Outside a `FormGrid` a `FormRow` lays itself out as a plain column.

> [!NOTE]
> Subgrid needs a browser from late 2023 or newer. Older browsers still render the rows, only without cross-column alignment.

## Put controls side by side

A search box, a dropdown, a button group and a switch in one row sit on one line. Use `DataTableFilterBar` for the filters of a list, a table or not; other controls go in as its children:

```tsx
<DataTableFilterBar
  noun={{ singular: "endpoint", plural: "endpoints" }}
  filters={filters}
  onFiltersChange={setFilters}
  facets={[{ id: "plugin", label: "Plugin", options: plugins }]}
>
  <SegmentedControl ariaLabel="Read or write" options={effects} value={effect} onValueChange={setEffect} />
</DataTableFilterBar>
```

In a row of your own, use `items-center` and one control size. A visible label above only one of the controls moves the others off its line, so name a filter by its options ("Any plugin") instead. A component never sets `self-start` or another `self-*` on itself: the row decides where its controls sit.

A button after the last `FormRow` of a row goes in `FormRowAction`: it leaves the height of the labels free, so the button lines up with the fields without a margin of yours.

## Put an icon in an input

Pass `leadingIcon` to `Input` or `PasswordField`. The control makes the room for it, so do not lay an icon over an input that has its own `pl-9`.

```tsx
import { Mail } from "lucide-react";

<Input leadingIcon={<Mail aria-hidden />} aria-label="Email" type="email" />;
```

## Report a missing or wrong value

The browser's own messages appear in the browser's language and look like nothing else in the app. `useFormErrors` turns them off and gives you our words instead. The rules stay on the inputs (`required`, `type="email"`, `minLength`).

```tsx
import { Button, FormRow, Input, useFormErrors } from "@checkstack/ui";

export function SubscribeForm({ onSubscribe }: { onSubscribe: () => void }) {
  const errors = useFormErrors();
  return (
    <form
      {...errors.formProps({
        onSubmit: (event) => {
          event.preventDefault();
          onSubscribe();
        },
      })}
    >
      <FormRow label="Email" htmlFor="email" required error={errors.errorOf("email")}>
        <Input id="email" type="email" required />
      </FormRow>
      <Button type="submit">Subscribe</Button>
    </form>
  );
}
```

`onSubmit` runs only when every field is fine. Before that the first wrong field gets the focus. A form without such rules takes a plain `noValidate`.

## Free text with suggestions

A native `<datalist>` draws its own arrow and height, so it breaks alignment. Use `SuggestInput` for free text with suggestions (header names, units), and `ResourcePicker` with `useLocalResourceSource` to pick from a fixed list such as time zones.

```tsx
import { SuggestInput } from "@checkstack/ui";

<SuggestInput
  id="header-name"
  value={name}
  onValueChange={setName}
  suggestions={["Accept", "Authorization", "Content-Type"]}
/>
```

## Guards

| Guard | Fails when |
| --- | --- |
| `core/e2e/tests/page-frame.spec.ts` and `bun run check:storybook` | controls side by side in a flex row, or labeled fields side by side in a grid, are not on one line, measured on every page and in every story |
| `core/ui/src/components/shared-layout.guard.test.tsx` | a shared component sets `self-*` on itself |
| `scripts/form-layout.test.ts` | frontend code has a raw `<label>` (use `Label` or `FormRow`), a `<datalist>` or `list=` on an input, an `h-*` class on a control, or a grid / flex container whose direct children hold two or more labeled controls, also through a component of the same file that only wraps its `children` in one (use `FormGrid`) |
| `scripts/form-parts.test.ts` | a label, hint or placeholder says "optional", an input is padded for a hand-placed icon, a `<form>` lets the browser report problems, or a page guards unsaved changes without a save bar |
| `core/ui/src/components/controlHeight.test.tsx` | a control in `@checkstack/ui` does not carry the shared height, or carries another `h-*` |
| `bun run check:storybook` | rows side by side in a `FormGrid` story do not share their control top (measured in Chromium) |

An inline pair (a switch or checkbox next to its caption in one `flex` row) is not a labeled column and is allowed.
