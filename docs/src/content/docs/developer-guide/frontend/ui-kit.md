---
title: "UI kit: use these instead of raw elements"
description: "The shared @checkstack/ui components that replace hand-rolled buttons, lists, boxes, headings, dates and copy buttons, with the API of each."
---

`@checkstack/ui` is the one place where the Porcelain look is decided: radius, borders, opaque fills, control heights, focus rings and hover colors. A frontend that hand-writes a `<button className="...">`, a `<dl>` or a `<pre>` re-decides all of that and drifts. This page lists the shared component for every recurring pattern, so you reach for it before you write markup. Every component has a Storybook story under `core/ui/stories/`.

> [!IMPORTANT]
> The guard `bun run check:ui-kit` fails when a frontend package hand-rolls one of the patterns below. See [UI guards](/checkstack/developer-guide/frontend/ui-guards/#ui-kit-consistency) for the baselines and the inline escape hatch.

## Use these instead of raw elements

| You were about to write | Use instead |
|---|---|
| `<button className="text-link underline">Choose none</button>` | `<Button variant="link" size="inline">` |
| `<Link className="text-primary hover:underline">` | `<Link className={linkClass}>` |
| An icon-only `<button>` (close, remove, move up) | `IconButton` |
| An icon-only delete button | `DeleteIconButton` |
| A bin or pencil from `lucide-react` | `kind` in a row action, `ActionIcon` in a button with words |
| A Cancel button | `CancelButton`; `DialogCancel` in a dialog footer |
| A "Save limit" button under a settings form | `SettingsForm`, or `SettingsSaveBar` |
| An icon as the first child of `Alert` | `<AlertIcon><Icon /></AlertIcon>` |
| A figure in display size | `StatTile` (`variant="plain"` inside a card), or `KpiValue` without a label |
| `text-[11px]` | `text-xs`; `CHART_FONT_PX` inside an SVG |
| A "View all" link of a section | `SectionCardAction` in the `action` of `SectionCard` |
| A bordered toolbar or trigger `<button>` | `Button variant="secondary"` |
| A row of toggle buttons | `SegmentedControl` (`mode`, `count`, `wrap`) |
| A selectable card (`role="radio"`, `aria-pressed`) | `OptionCardGroup` + `OptionCard` |
| `<input type="radio">` | `RadioGroup` + `RadioGroupItem` |
| A search field with a magnifier | `SearchInput` |
| A removable, toggleable or "+ Add" pill | `Chip` |
| A static label pill or `<code>` badge | `Badge` (`size="sm"`, `mono`, `truncate`) |
| A combobox popover row (`role="option"`) | `ListboxOption` |
| A list row that is one button with free-form content (opens a drawer or detail) | `RowButton` |
| A popover menu row (`role="menuitem"`) | `DropdownMenuItem` (`disabled`, `tone`, `dense`, `selected`) inside a `MenuList` (`ariaLabel`, `onClose`), which names the menu and brings the arrow keys |
| `<dl>` label/value grid | `FactList` (`size`, `layout`, `columns`, `divided`, `mono`, `labelWidth`; from `10rem` up the label goes above its value on a phone) |
| `<table>` | `Table` (`density="compact"`, `bare`) |
| `<details>` or a hand-written `aria-expanded` row | `Disclosure` (`variant="row"`), `useDisclosure`, `SectionCard collapsible` |
| A bordered `div` with padding | `Panel` inside a page or card; `SectionCard` / `Card` for a section |
| `<h3 className="text-sm font-semibold">` inside a card | `Subheading` |
| `<pre>` | `CodeBlock`; `InlineCode` for `<code>`; `Kbd` for `<kbd>` |
| A muted "No X." paragraph | `EmptyHint` (small part) or `ListEmptyState embedded` (a list) |
| A "Loading..." paragraph | `Skeleton`, `Spinner label="..."`, `QueryBoundary` |
| A destructive error line for a failed read | `QueryErrorState compact` |
| A destructive error line under a field (`live={false}`: an error value in a table cell) | `FormError` |
| An icon laid over an input with `pl-9` | `leadingIcon` on `Input` / `PasswordField` |
| "(optional)" in a label | `optional` on `FormRow` / `Label` |
| The browser's own form messages | `useFormErrors` |
| A hand-made progress bar | `ProgressBar` (several parts: `DistributionBar`) |
| `navigator.clipboard.writeText` | `useCopyToClipboard`, `CopyButton`, `CopyableValue` |
| `date-fns` `format()` / `formatDistanceToNow()` | `DateTimeText`, `useDateFormatters` |
| A "Danger zone" card with a delete button | `DangerZone` |
| `animate-spin` | `Spinner` (`icon` for a refresh icon) |
| A hand-rolled back link | `BackLink asChild` around a router `Link` |
| `hover:bg-accent` / `hover:bg-muted` | `hover:bg-hover` |

## Names of props

Every component uses the same word for the same thing, so what you know from one component holds for the next. `scripts/ui-prop-names.test.ts` fails on a component that does not.

| You pass | Name | Notes |
|---|---|---|
| A name that only a screen reader reads | `ariaLabel` (also `ariaLabelledBy`, `ariaDescribedBy`) | `label` is text people see. On an icon-only button (`IconButton`, a row action) `label` is the name and the tooltip. A component that passes every DOM attribute on (`Button`, `Input`, `Panel`) keeps `aria-label`. |
| A value and its change | `value` + `onValueChange(value)` | A second value of a component uses the same pair: `open` + `onOpenChange`, `checked` + `onCheckedChange`, `expanded` + `onExpandedChange`. `onChange` is only the DOM event of `Input`, `Textarea` and the like. |
| Nothing selected or entered | `null` | Several values: `[]`. |
| How many can be picked | `mode`: `"single"`, `"optional"`, `"multiple"` | `optional` is one or none. The type of `value` follows `mode`. |
| An action runs | `pending` | `loading` means that data is still being read. |
| Texts of a dialog | `description`, `confirmLabel`, `cancelLabel`, `pendingLabel` | |
| A color with a meaning | `tone`, of the type `Tone` | See below. How a control looks is `variant`. |
| A size | `size`: `xs`, `sm`, `md`, `lg` | On a control that is also a native input: `controlSize`. |
| The level of a heading | `headingLevel` | |
| The thing a text talks about | `noun` | "Public link" in "Public link copied". |

```ts
type Tone = "neutral" | "muted" | "info" | "success" | "warning" | "danger";
```

A component that has no use for a tone leaves it out of its type (`RowAction` takes `neutral`, `success` and `danger`), but never brings a word of its own. The health of a system is not a tone: `StatusBadge` and `StatusGlyph` take a `status`.

`SegmentedControl`, `RadioGroup`, `OptionCardGroup`, `Tabs`, `Select` and `Accordion` take the type of their values from what you pass, so `onValueChange` needs no cast:

```tsx
const [range, setRange] = useState<"day" | "week">("day");

<SegmentedControl
  ariaLabel="Range"
  options={[
    { value: "day", label: "Day" },
    { value: "week", label: "Week" },
  ]}
  value={range}
  onValueChange={setRange}
/>
```

## Buttons and actions

`Button` has `size="inline"`: no box, inherits the font size, wraps with the surrounding text. Combine it with `variant="link"` for a text action inside a sentence.

```tsx
<p className="text-xs text-muted-foreground">
  All systems are chosen.{" "}
  <Button variant="link" size="inline" onClick={clear}>Choose none</Button>
</p>
```

`IconButton` is the one icon-only button. `label` is required: it is the accessible name and the tooltip. Sizes are `md` (32px), `sm` (24px) and `xs` (20px).

```tsx
<IconButton label="Dismiss" icon={<X />} size="sm" onClick={onDismiss} />
```

`DeleteIconButton` is every delete button that shows an icon alone: the same red bin everywhere. `label` names the thing it deletes. It takes the props of `IconButton` except `icon` and `variant`.

```tsx
<DeleteIconButton label={`Delete ${team.name}`} size="sm" onClick={onDelete} />
```

`ActionIcon` is the icon of a common action for a button that says what it does. It takes the same `kind` as a [row action](/checkstack/developer-guide/frontend/data-table/#row-actions).

```tsx
<Button variant="destructive"><ActionIcon kind="delete" />Delete team</Button>
```

`CopyButton` copies a value with the standard toast and a check mark for two seconds. `useCopyToClipboard({ noun })` returns `{ copy, copied }` for custom UI.

```tsx
<CopyButton value={url} noun="Public link" />              {/* icon only */}
<CopyButton value={url} noun="Public link" text="Copy link" />
```

### Links

`linkClass` is the one look of a text link: blue and underlined, always. Color alone does not mark a link for everybody, and an underline on hover never shows on a touch screen. `Button variant="link"` and the links in `Markdown` use it too.

```tsx
import { linkClass } from "@checkstack/ui";

<Link to={checkPath} className={linkClass}>{check.name}</Link>
```

A link that is a whole row, card or navigation item needs no underline: its shape already shows that it can be pressed.

### Touch size

Every control of the kit gives a finger at least 44 by 44 px. This applies only where the pointer is a finger (`pointer: coarse`), so the desktop layout stays dense. A control you have to write by hand takes one of these classes:

| Class | Use |
|---|---|
| `touchTarget` | the box grows to 44 by 44 px; the default choice |
| `touchTargetSmall` | a small control with a border or fill: the box is 32 px, an invisible area fills the 44 px |
| `touchTargetTiny` | the same for a chip in a line of text, with a box of 24 px |
| `touchTargetHeight` | height only, for a control as wide as its text or its row |
| `touchHitArea` | an invisible area around a control that must keep its size; only where it stands alone, because the area may cover a close neighbor |

Links and buttons inside a sentence keep the height of the line. A text link that stands alone (a list entry, a table cell, "Open run" at the end of a row) takes `standaloneLinkClass` instead of `linkClass`:

```tsx
<li>
  <Link to={runHref} className={standaloneLinkClass}>Open run</Link>
</li>
```

## Choices

```tsx
<RadioGroup value={value} onValueChange={setValue} ariaLabel="Visibility">
  <RadioGroupItem value="private" label="Private" description="Only you." />
  <RadioGroupItem value="team" label="Team" />
</RadioGroup>

<OptionCardGroup ariaLabel="Level" columns={3} value={level} onValueChange={setLevel}>
  <OptionCard value="standard" title="Standard" description="Counts and versions." />
</OptionCardGroup>
```

`OptionCardGroup` has three modes. `single` (default) is a radio group with roving focus and arrow keys; a group whose `value` matches none of its cards (one of several groups sharing a pick) keeps every card tabbable. `mode="multiple"` takes a list as `value` and is a set of independent toggle buttons. `mode="action"` takes `onAction(value)`: each card is a one-shot "add this" button that never holds a selection. A selected card is always the ink border plus the selection fill. `descriptionAs="description"` keeps the description out of the card's accessible name (`aria-describedby`); `"tooltip"` also hides it visually and shows it as the card's tooltip, for compact cards.

`SegmentedControl` has three modes:

| Props | Meaning |
|---|---|
| `mode="single"` (default), `value: T` | exactly one is selected (a radio group: one tab stop, arrow keys move and select); falls back to a dropdown when it does not fit |
| `mode="optional"`, `value: T \| null` | clicking the selected segment clears it (a filter that can be off) |
| `mode="multiple"`, `value: T[]` | a toggle set (weekdays, severity bands) |

Options accept `count`, `icon` and `ariaLabel` (a descriptive accessible name for a short visual label, such as "Down 1" announced as "Show only down systems"). The single and optional modes are radios and toggle buttons respectively. `wrap` lays the segments out as separate wrapping buttons; only the plain single-choice control can become a dropdown.

## Search, chips and lists

```tsx
<SearchInput value={query} onValueChange={setQuery} what="systems" />

<Chip onRemove={() => remove(team.id)}>{team.name}</Chip>
<Chip selected={on} onClick={toggle}>Errors</Chip>
<Chip variant="dashed" onClick={openPicker}>Add team</Chip>
<Chip tone="danger" selected={on} onClick={toggle} icon={<Icon />}>Error</Chip>
<PopoverTrigger asChild><Chip trailingIcon={<ChevronDown />}>3 systems</Chip></PopoverTrigger>
```

`what` names what is searched, in the plural. The field writes "Search systems" from it, as placeholder and as accessible name.

A `Chip` with `onClick` and `selected` is a toggle (`aria-pressed`); with `onClick` alone it is a plain button, so it can be a popover trigger. Give a chip that opens something a `trailingIcon` chevron: it stays visible when the label is cut off. `tone` tints the icon and the selected border from the status tokens.

`ListboxOption` is a row of a listbox popover: put it in an element with `role="listbox"`. It is focusable and chosen with a click or Enter / Space, and it takes a `trailing` slot. In an input-driven combobox pass `managedFocus` (focus stays in the input, the row is not a tab stop) and point `aria-activedescendant` at the active row's `id`; mouse down is default-prevented so the input never blurs before the click lands. `DropdownMenuItem` is for a menu of actions.

## Display

`FactList` renders label/value pairs. `label` may be any node; give such a fact a `key`.

```tsx
<FactList
  size="sm"
  mono
  labelWidth="8rem"
  facts={[
    { label: "Host", value: host },
    { label: "Version", value: version },
  ]}
/>
<FactList layout="stacked" columns={3} facts={stats} />
```

`Panel` is a bordered box inside a page, card or dialog, with an opaque fill by construction (`surface="raised"` or `"inset"`, `padding` of `none`, `sm`, `md` or `lg`). A top-level titled section is a `SectionCard`; a page surface is a `Card`.

### Which surface

| You have | Use |
|---|---|
| A titled section of a page, with rows or actions | `SectionCard` |
| A page surface with free content | `Card` |
| A card on a system page, or in one of its extension slots | `DetailCard` |
| The same card, folded away until somebody opens it | `CollapsibleDetailCard` |
| A box inside a page section, card or dialog | `Panel` |

### Which label

| You have | Use |
|---|---|
| A health or lifecycle state | `StatusBadge` (`status="neutral"` when the row already has a color) |
| A count of problems | `CountPill` |
| A step's last run | `StepBadge` |
| Who can see an update or a link | `VisibilityBadge`, or `visibilityLabel({ visibility })` for the word alone |
| A plain tag (a type, a version) | `Badge` |

`Subheading` is the heading inside a card or sheet (`headingLevel` 2 to 4, `variant="title"` or `"label"`, `icon`, `count`, `actions`). It carries no outer margin: space it with the parent's `space-y-*`.

`CodeBlock` shows read-only text; `copyNoun` adds a copy button and names what it copies. `CopyableValue` is for a value that is copied as the primary action and takes `truncate`, `inline` and `maxHeight`. Both are the same bordered box; long lines wrap on a phone, and `CodeBlock` scrolls sideways from `sm` up. `onCopied` runs after the button or a copy by hand.

A value that is shown once goes into [`ShownOnceDialog`](/checkstack/developer-guide/frontend/dialogs/#values-that-are-shown-once), never on the page.

```tsx
<CodeBlock code={body} ariaLabel="Response body" maxHeight="sm" copyNoun="Response body" />
```

`ProgressBar` is a `role="progressbar"` meter; give `ariaLabel` and show the value as text next to it, because tone alone is not a signal. A stacked bar is `DistributionBar`.

`Badge` takes `size="sm"`, `mono` and `truncate`. It renders a `span`, so it can stand inside a sentence. 

`StatTile` is a figure with a label: `value`, `note` (one muted line below), `tone`, `delta` and `sparkline`. Inside a card pass `variant="plain"`, which has no frame. `KpiValue` is the figure alone; it has `size="lg"` (30px). Both use the normal typeface with digits of equal width.

```tsx
<StatTile variant="plain" label="Waiting" value={12} note="Oldest: 3 minutes" />
```

## The page frame

Every page starts with `PageLayout` (or `SettingsPageLayout` under Settings). The title row has one order everywhere: name, status, facts, main button, further buttons, star, "...".

```tsx
<PageLayout
  title={incident.title}
  status={{ kind: "neutral", label: "Investigating" }}
  meta="Payments API, since 14:02"
  allowed={allowed}
  loading={loading}
  createAction={<Button onClick={resolve}>Resolve</Button>}
  actions={<FollowButton target={incidentTarget} resourceKey={incident.id} label={incident.title} />}
  moreActions={<IncidentMenu incident={incident} />}
>
  {/* ... the sections of the page */}
</PageLayout>
```

| Prop | Use |
|---|---|
| `status` | The object's status: a status (`"down"`), or `{ kind, label }` when its states have their own words. The only place for it on a detail page. |
| `meta` | One line of facts under the name |
| `createAction` | The main button. Hidden while an empty state with `ownsCreateAction` carries it. A tab reports its own with `usePageCreateAction`. |
| `actions`, `moreActions` | Further buttons, then the "..." menu. On a phone the menu stays beside the main button. |
| `allowed` with `loading` | The access verdict. The types take both or neither. A refused page shows its title and `AccessDenied`, without facts or buttons. `AccessDenied` leads back to the page above it in the breadcrumbs, if the person may open that one, and to Home. |

`NotFound` REPLACES the page of an object that is not there. `backTo` is required. Render it for a refused read of that one object too: the text is the same, so nobody learns that an object exists which they may not see.

```tsx
if (isObjectMissing(read)) {
  return <NotFound subject="incident" backTo={{ label: "incidents", to: resolveRoute(incidentRoutes.routes.overview) }} />;
}
```

`PageBleed` runs a block to both edges of the page (a sticky action bar). Never write a negative margin for it: the gutter differs per screen, and the page would scroll sideways.

`SettingsLink` names a settings page inside a sentence and links to it. A person who may not open the page reads the name without a link.

## States

`EmptyHint` is the one-line nothing-here note for a small part of a form or card. A list that IS the card is `ListEmptyState embedded`. Render either only for a ready read: a failed read is `QueryErrorState` (`compact` for a popover, picker or row), never empty.

`Spinner` takes `label` (visible text, a `status` row) and `icon` (spin `RefreshCw`, with the low-power gate inside). `Disclosure variant="row"` is a full-width header row with a `trailing` slot outside the toggle button. `Table` takes `density="compact"` and `bare`. `BackLink asChild` wraps a router link:

```tsx
<BackLink asChild><Link to={systemsRoute}>Systems</Link></BackLink>
```

`DangerZone` is the delete section of a settings page: a destructive-bordered section with one action behind a confirmation. `confirm` takes the same facts as [`confirmDelete`](/checkstack/developer-guide/frontend/plugin-ux-hooks/#confirmations); a promise returned by `onConfirm` keeps the dialog open until it settles.

```tsx
<DangerZone
  description="Deleting a stream removes its logs and tokens."
  actionLabel="Delete stream"
  confirm={{ type: "stream", name: stream.name, loses: "Its logs and tokens are deleted.", typeToConfirm: true }}
  onConfirm={() => remove.mutateAsync({ id: stream.id })}
  pending={remove.isPending}
/>
```

## Dates

Every date shown in the UI goes through `DateTimeText`, which renders in the user's display time zone and follows a change of that preference. `date-fns` `format()` uses the browser zone and ignores the preference, so it is banned in UI code.

| Mode | Example |
|---|---|
| `relative` (default) | `5 minutes ago`, full date as the tooltip, live every 30 seconds |
| `datetime` | `Jan 5, 2025, 2:30 PM` |
| `datetime-seconds` | `Jan 5, 2025, 2:30:05 PM` |
| `date` | `Jan 5, 2025` |
| `time` | `2:30 PM` on the viewer's clock |

```tsx
<DateTimeText value={run.startedAt} mode="datetime-seconds" />
```

For a date that ends up in a string (an `aria-label`, a toast) use the hook:

```tsx
const format = useDateFormatters();
const label = `${row.name}, ${format.dateTimeSeconds(cell.timestamp)}`;
```
