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
<Input value={name} onChange={(event) => setName(event.target.value)} />
<Select value={kind} onValueChange={setKind}>
  <SelectTrigger controlSize="sm">
    <SelectValue />
  </SelectTrigger>
</Select>
```

Never put an `h-*` class on a control: pass `controlSize="sm"` instead. A control that sets its own height is exactly how two fields end up a few pixels apart. `core/ui/src/components/controlHeight.test.tsx` renders every control and asserts it carries the shared height and no other `h-*`; add a new control to that test.

## Label and lay out with FormRow and FormGrid

`FormRow` is one labelled control: a label line, an optional `hint` under the label, the control, then `help` and `error` under the control. Side-by-side fields go in a `FormGrid`, which collapses to one column on small screens:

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
    hint="How often a failed request is repeated."
    help="0 disables retries."
    error={retriesError}
    errorId="retries-error"
  >
    <NumberInput id="retries" value={retries} onChange={setRetries} aria-describedby="retries-error" />
  </FormRow>
</FormGrid>
```

How the alignment is guaranteed:

- Each `FormRow` in a `FormGrid` spans four grid tracks (label line, hint, control, help or error) through CSS subgrid. A hint, an icon or an error on one row makes that track taller for every row in the same row group, so the controls stay on one line.
- The label line has a fixed height, so an `icon` (rendered before the label text) can never move the control.
- `columns` is 1 to 4 (default 2). For uneven columns pass a class, for example `className="sm:grid-cols-[1fr_8rem]"`; the rows still share tracks.
- A button next to the fields (Refresh, Clear filters) goes in `FormGridAction`, which sits on the control line.
- A switch row uses `inline`, and a row that spans columns uses `className="sm:col-span-2"`.

Outside a `FormGrid` a `FormRow` lays itself out as a plain column.

> [!NOTE]
> Subgrid needs a browser from late 2023 or newer. Older browsers still render the rows, only without cross-column alignment.

## Free text with suggestions

A native `<datalist>` draws its own arrow and height, so it breaks alignment. Use `SuggestInput` for free text with suggestions (header names, units), and `ResourcePicker` with `useLocalResourceSource` to pick from a fixed list such as time zones.

```tsx
import { SuggestInput } from "@checkstack/ui";

<SuggestInput
  id="header-name"
  value={name}
  onChange={setName}
  suggestions={["Accept", "Authorization", "Content-Type"]}
/>
```

## Guards

| Guard | Fails when |
| --- | --- |
| `scripts/form-layout.test.ts` | frontend code has a raw `<label>` (use `Label` or `FormRow`), a `<datalist>` or `list=` on an input, an `h-*` class on a control, or a grid / flex container whose direct children hold two or more labelled controls (use `FormGrid`) |
| `core/ui/src/components/controlHeight.test.tsx` | a control in `@checkstack/ui` does not carry the shared height, or carries another `h-*` |
| `bun run storybook:test` | rows side by side in a `FormGrid` story do not share their control top (measured in Chromium) |

An inline pair (a switch or checkbox next to its caption in one `flex` row) is not a labelled column and is allowed.
