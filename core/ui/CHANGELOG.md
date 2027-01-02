# @checkstack/ui

## 2.0.1

### Patch Changes

- 20d9252: Draw the phone layout from the first render. A menu button was replaced right
  after the page appeared, so a press in that moment was lost.
- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/template-engine@1.0.1

## 2.0.0

### Major Changes

- fe5dedc: Every test-connection RPC (integration, secrets, telemetry, auth strategy, storage probe) now returns `{ ok, message, details?, durationMs? }`.

  BREAKING CHANGES:

  - Integration `testConnection` / `testProviderConnection` return `ok` instead of `success`, and `message` is always present.
  - The shared connection-test panel types come from `@checkstack/common`.

- fe5dedc: One duration formatter for the whole platform: `formatDuration({ ms, style, smallest, maxParts, fractional })` in `@checkstack/common`. The per-plugin copies delegate to it.

  BREAKING CHANGES:

  - `@checkstack/ui`: `formatDuration` is removed. Import `formatDuration` from `@checkstack/common`.
  - `@checkstack/automation-frontend`: `formatDuration` is removed. Use `runElapsed({ startedAt, finishedAt })` for a run's elapsed time, or `formatDuration` from `@checkstack/common`.

- fe5dedc: Remove dead UI components, helpers and density tokens, drop the `outline` alias of `Button`, and give every exported component a typechecked story. Add `useLocalResourceSource`, `searchLocalResources` and `resolveLocalResources`, so a `ResourcePicker` can pick from a short list the caller already holds.

  BREAKING CHANGES:

  - `AccessGate` is removed. Gate with `useGatedMutation`, `accessApi.useProcedureAccess` or `PageLayout`'s `allowed` prop.
  - `CommandPalette`, `SEARCH_TRIGGER_PLACEHOLDER`, `SEARCH_SHORTCUT_KEY` and `isMacPlatform` are removed. Use `SearchShortcutHint` and `SEARCH_TRIGGER_LABEL`.
  - `EditableText`, `NavItem`, `PaginatedList`, `Slider`, `SubscribeButton`, `TemplateInput`, `TemplateInputToggle`, `RequestWaterfall` and `SkeletonTableRows` (and their props types) are removed. No product code used them.
  - `SystemMultiSelect` is removed. Use `ScopedResourcePicker` from `@checkstack/auth-frontend` for resources on the server, or `ResourcePicker` with `useLocalResourceSource` for a list you already hold.
  - `SelectScrollUpButton` and `SelectScrollDownButton` are no longer exported. `SelectContent` renders them.
  - `layoutWaterfall`, `summarizeRibbon`, `semicircleGauge`, `clampFraction`, `filterRows`, `tightenSpaces`, `isNavRouteActive` and the `WaterfallPhase`, `LaidOutPhase`, `WaterfallLayout`, `RibbonSummary` and `GaugeArc` types are removed.
  - `Button` no longer accepts `variant="outline"`. Use `variant="secondary"`.
  - The density tokens `--d-control-h`, `--d-nav-row`, `--d-num`, `--d-title`, `--d-chip` and `--d-card-r` are removed. Use `rounded-lg` instead of `rounded-[var(--d-card-r)]`.

- fe5dedc: One way to ask, one way to show a secret, and calmer dialogs.

  - `useConfirm()` gains `confirmDelete({ type, name, loses })`, `confirmAction({ action, name, effect })` and `confirmDiscard()`. You pass facts; the title "Delete Payments?", the sentence and the button "Delete team" come from the kit. With `run` the work happens inside the dialog: spinner and "Deleting...", and an error in place.
  - Discarding edits: "Keep editing" is the filled button with the focus, leaving is outlined in red, in every editor.
  - `ShownOnceDialog` shows a token, secret or link that cannot be shown again, and asks before it is closed without a copy.
  - `CancelButton` is the one outlined Cancel outside a dialog.
  - A confirmation without a message no longer leaves a gap, an info confirmation shows an info sign instead of a check mark, and the X is off while the action runs.
  - The hole above dialog buttons is gone. The buttons of a dialog over a dialog stand out, because the lower one is dimmed.
  - A `Sheet` never starts with the focus on a button such as "Delete".
  - A long address in a toast wraps, and its close button is a normal icon button.
  - `CopyableValue` and `CodeBlock` are the same box with the copy button inside; long lines wrap on a phone.
  - `DangerZone` takes delete facts in `confirm` and waits for a promise from `onConfirm`.

  BREAKING CHANGES:

  - `PopoverContent` is padded (`p-3`). Pass `flush` when the content brings its own rows; a `p-*` class still wins.
  - `confirmButtonVariant` takes `{ variant, mainAction }`, and `confirmationVariantStyles` has no `confirmClassName`.
  - `DialogCancel` accepts only the `secondary` and `primary` variants.
  - The default discard prompt reads "Your changes are not saved." with the button "Discard changes".

- fe5dedc: `Badge` renders a `span`, so it is valid inside a paragraph or a heading. It looks the same as before.

  BREAKING CHANGES:

  - `Badge` no longer takes `as`. Remove the prop; it always renders a `span`.

- fe5dedc: Every picker uses `null` for "nothing selected", so the state of one picker fits the next.

  BREAKING CHANGES:

  - `ResourcePicker`, `DateTimePicker` and `ConnectorTypePicker` in `@checkstack/ui` take `null` instead of `undefined` while nothing is selected, and `ResourcePicker` and `DateTimePicker` report it the same way in `onChange`.
  - `ScopedResourcePicker` in `@checkstack/auth-frontend` does the same when it picks one resource.
  - The wall-link environment and target pickers (`WallLinkEnvironmentPickerProps`, `WallLinkTargetPickerProps`) take and report `null`.

- fe5dedc: The props of `Dialog`, `Sheet`, `Popover`, `Select`, `Accordion` and `Toast` and the icon props are Checkstack's own types, so a new major of the headless library behind them does not break a plugin.

  BREAKING CHANGES:

  - Dialog, Sheet, Popover, Select and Accordion parts take `DialogProps`, `PopoverProps`, `SelectProps` and the other prop types exported from `@checkstack/ui`. A prop that only the library behind them knows no longer compiles.
  - `buttonVariants` is a plain function that returns the class names; `ButtonProps` no longer extends the variant types of `class-variance-authority`.
  - `loadAjv()` resolves to nothing; call `getAjv()` after it.

- fe5dedc: A failed run reads well everywhere.

  - The system page says why a check failed in the words of its rule ("Status code is 503, not 200") instead of "Assertion failed: statusCode equals 200". Runs from before this release read the same way.
  - Run details show readable names and values ("Kind of failure: Connection") without the stored field name, and long values wrap instead of being cut.
  - `SelectTrigger` has `wrap`: a long value is shown in full on several lines.
  - `SaveChangesButton` is the save button of an edit dialog. It is off and reads "No changes" until something changed.
  - The note in the save bar of an editor is no longer cut on a phone.

  BREAKING CHANGES:

  - The confirmation action `update` is gone. Use `saveChanges`, whose button says "Save changes".

- fe5dedc: `SettingsForm` is built on `SchemaForm`: sections, durations, enum labels and bounds come from the schema's `field.*` hints, every problem is listed above the save bar instead of disabling Save, and Discard restores the loaded value. The `variant` prop is removed. `onSave` may return a promise, and `SchemaForm` takes `saving` for a save in flight outside the form.

  The generic form renderer edits a plain number whose key names its unit (`timeoutMs`, `retentionDays`, `windowMinutes`) with the duration input, stored in the same unit, and shows a number field's schema bounds as a hint instead of native `min` / `max` attributes.

  BREAKING CHANGES:

  - The `variant` prop of `SettingsForm` is removed. Drop it; the form always renders the schema-driven layout.

- fe5dedc: `QueryBoundary` renders a `GatedRead`: loading, then nothing for a denied read (or the `denied` slot), then the error state with retry, then idle, missing, empty (worded by the read's scope: "No X you can see" when filtered) and data. `ListEmptyState` takes a `scope`. `useEditorForm` seeds only from a ready, non-placeholder read and reports a failed or denied loader as an error (`isError`, new `isDenied`), so an editor never opens on its defaults over real settings.

  BREAKING CHANGES:

  - `QueryBoundary`'s `query` / `queries` take a `GatedRead` (from `useGatedQuery`), not a TanStack query result. Its `empty` may be a node, a preset or `({ scope }) => node`.
  - `useEditorForm`'s `useLoader` returns a `GatedRead` (pass `client.<proc>.useGatedQuery(input, options)`); `EditorLoaderResult` is now `GatedRead`.

- fe5dedc: Remove the IDE layout, which no editor uses any more (the health check editor is now one page).

  BREAKING CHANGES:

  - `IDELayout`, `IDETreeNode`, `IDETreeSection`, `IDEStatusBar`, `IDEValidationDot` and the `ValidationIssue` type are removed from `@checkstack/ui`. Lay an editor out as one page of sections (see the health check editor) and list Save blockers next to its Save button.

- fe5dedc: Every component of the UI kit uses the same prop name for the same thing: `ariaLabel`, `value` with `onValueChange`, `mode`, `pending`, `tone` with one exported `Tone` type, `size="md"` and `headingLevel`. The deep source paths have stable names. How the components look and behave does not change.

  BREAKING CHANGES:

  - The old prop names, prop values and type names are gone. Replace each with the 1.0 name from the table below.
  - The compiler reports almost all of them. It accepts any attribute with a hyphen, so search by hand for `aria-label`, `aria-labelledby` and `aria-describedby` on the controls in the second row and write the `aria...` prop instead.
  - "Nothing selected" is `null`. Compare with `null`, not with `undefined` or `""`.
  - Import the Monaco Vite helper, the type generator, the fonts and the themes from the new paths in the last row.

  | Topic                                                                                                                                                | Before                                                                                                                                                                                                                                                                                                                                                                          | 1.0                                                                                                         |
  | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
  | Name only a screen reader reads                                                                                                                      | `label` (`ClickableCard`, `HoverFlyout`, `ListView`, `LocaleTabs`, `MenuList`, `ProgressBar`, `SchemaViewer`, `SectionCardSkeletonRows`, `TableScroller`, `VirtualList`, `ChartNoData`), `srLabel` (`NoValue`), `accessibleLabel` (`StepBadgeDescription`), `scrollLabel` (`Table`)                                                                                             | `ariaLabel`, on `Table` `scrollAriaLabel`                                                                   |
  | ARIA props of the kit's own controls (`Toggle`, `NumberInput`, `DurationInput`, `ResourcePicker`, `TemplateValueInput`, `SectionCardRow`, `Spinner`) | `aria-label`, `aria-labelledby`, `aria-describedby`                                                                                                                                                                                                                                                                                                                             | `ariaLabel`, `ariaLabelledBy`, `ariaDescribedBy`                                                            |
  | What a copy button copies                                                                                                                            | `label` (`CopyButton`, `CopyableValue`, `useCopyToClipboard`), `copyLabel` (`CodeBlock`)                                                                                                                                                                                                                                                                                        | `noun`, on `CodeBlock` `copyNoun`                                                                           |
  | A value goes out                                                                                                                                     | `onChange` (`NumberInput`, `DurationInput`, `TimeOfDayInput`, `DateTimePicker`, `SuggestInput`, `ColorPicker`, `MarkdownEditor`, `CodeEditor`, `TemplateValueInput`, `ResourcePicker`, `KeyValueEditor`, `SecretEnvEditor`, `ContextSampleEditor`, `LocaleTabs`, `DynamicForm`, `SchemaForm`, `SchemaFormSections`, `MultiTypeEditorField`), `onSelect` (`ConnectorTypePicker`) | `onValueChange`                                                                                             |
  | `ConnectorTypePicker`, the "Change" button                                                                                                           | `onChange`                                                                                                                                                                                                                                                                                                                                                                      | `onChangeClick`                                                                                             |
  | `Tabs`                                                                                                                                               | `activeTab`, `onTabChange`                                                                                                                                                                                                                                                                                                                                                      | `value`, `onValueChange`                                                                                    |
  | `DateRangeFilter`                                                                                                                                    | `onCustomChange`                                                                                                                                                                                                                                                                                                                                                                | `onCustomValueChange`                                                                                       |
  | `Stepper`, `useStepList`, `ListSelection`, `StatTile`                                                                                                | `onStepSelect`, `onChange`, `onChange`, `onToggleExpand()`                                                                                                                                                                                                                                                                                                                      | `onActiveStepChange`, `onStepsChange`, `onSelectedChange`, `onExpandedChange(expanded)`                     |
  | How many can be picked: `SegmentedControl`                                                                                                           | `allowDeselect`, `multiple`                                                                                                                                                                                                                                                                                                                                                     | `mode="optional"`, `mode="multiple"`                                                                        |
  | `OptionCardGroup`                                                                                                                                    | `mode="toggle"` with `values`, `onValuesChange`                                                                                                                                                                                                                                                                                                                                 | `mode="multiple"` with `value`, `onValueChange`                                                             |
  | `Accordion`                                                                                                                                          | `type="single" collapsible`, `type="multiple"`                                                                                                                                                                                                                                                                                                                                  | `mode="optional"`, `mode="multiple"`                                                                        |
  | `ResourcePicker`, `ScopedResourcePicker`                                                                                                             | `multiple`                                                                                                                                                                                                                                                                                                                                                                      | `mode="multiple"`                                                                                           |
  | Nothing selected or entered (`Select`, `RadioGroup`, `OptionCardGroup`, `Accordion`, `NumberInput`, `DurationInput`, `TimeOfDayInput`)               | `""` or `undefined`                                                                                                                                                                                                                                                                                                                                                             | `null`                                                                                                      |
  | An action runs                                                                                                                                       | `isLoading` (`ConfirmationModal`), `saving` (`SchemaForm`, `SettingsForm`, `EditorSaveBar`), `busy` (`LinksEditor`), `running` (`ResultViewer`)                                                                                                                                                                                                                                 | `pending`                                                                                                   |
  | `ConfirmationModal`                                                                                                                                  | `isOpen`, `onClose`, `message`, `confirmText`, `cancelText`, `loadingText`, `variant`                                                                                                                                                                                                                                                                                           | `open`, `onOpenChange`, `description`, `confirmLabel`, `cancelLabel`, `pendingLabel`, `tone`                |
  | `useConfirm()` options                                                                                                                               | `runningLabel`, `variant`                                                                                                                                                                                                                                                                                                                                                       | `pendingLabel`, `tone`                                                                                      |
  | `ShownOnceDialog`                                                                                                                                    | `onClose`                                                                                                                                                                                                                                                                                                                                                                       | `onOpenChange(open)`                                                                                        |
  | Color by meaning: `Alert`, `Toast`, `useToast().show`, terminal entries                                                                              | `variant`                                                                                                                                                                                                                                                                                                                                                                       | `tone`                                                                                                      |
  | Tone words                                                                                                                                           | `default`, `primary`; `ok`; `warn`, `degraded`; `down`, `error`, `destructive`; `unknown`                                                                                                                                                                                                                                                                                       | `neutral`; `success`; `warning`; `danger`; `muted`                                                          |
  | `StatTile` delta, and its helper                                                                                                                     | `sentiment: "good"`, `deltaSentiment`                                                                                                                                                                                                                                                                                                                                           | `tone: "success"`, `deltaTone`                                                                              |
  | Tone types                                                                                                                                           | `AlertVariant`, `ChipTone`, `ProgressTone`, `SparklineTone`, `StatTileTone`, `ChartTooltipTone`                                                                                                                                                                                                                                                                                 | `Tone`                                                                                                      |
  | Not a tone                                                                                                                                           | `Panel tone`, `Subheading tone`, `SectionCardMessage tone`                                                                                                                                                                                                                                                                                                                      | `surface`, `variant`, `kind`                                                                                |
  | Middle size                                                                                                                                          | `size="default"`, `size="base"`                                                                                                                                                                                                                                                                                                                                                 | `size="md"`                                                                                                 |
  | `NumberInput` height                                                                                                                                 | `size`                                                                                                                                                                                                                                                                                                                                                                          | `controlSize`                                                                                               |
  | Heading level                                                                                                                                        | `Subheading level={3}`, `CardTitle as="h2"`                                                                                                                                                                                                                                                                                                                                     | `headingLevel={3}`, `headingLevel={2}`                                                                      |
  | Import paths                                                                                                                                         | `@checkstack/ui/src/vite-monaco`, `@checkstack/ui/src/components/CodeEditor/generateTypeDefinitions`, `@checkstack/ui/src/fonts.css`, `@checkstack/ui/src/themes.css`                                                                                                                                                                                                           | `@checkstack/ui/host/vite-monaco` (for the platform only), `/type-definitions`, `/fonts.css`, `/themes.css` |

- fe5dedc: Smaller fixes in the shared components.

  - `PageLayout` keeps the "..." menu beside the buttons on a phone, also at 320 px.
  - `EditorSaveBar` shows Cancel, Discard and Save in one row on a phone.
  - `NoResultsState` and the filter bar of `DataTable` name what they clear: "Clear search", "Clear filters" or "Clear search and filters".
  - A `DataTable` inside a section with padding lines up with that section.
  - The hover line of `MultiSeriesChart` follows the pointer in a zoomed layout.
  - A closed form section says what is missing: "Not filled in yet: ...".
  - `SettingsSection keepTitle` shows the title also when the section is alone on its page.
  - `QueryErrorState` takes a `hint`, and `SectionCardError` is the failed read of a `SectionCard`. Options that could not be loaded offer "Try again".

  BREAKING CHANGES:

  - `CopyableValue` no longer takes `shownOnce` and `warningMessage`. Show a value that appears once with `ShownOnceDialog`.
  - `NoResultsState` needs `active` together with `onClear`: `active={{ search, filters }}`.
  - `DataTable surface={false}` adds no distance of its own any more. Inside a card without padding pass `surface="flush"`.
  - `SectionCardMessage` no longer takes `kind`. Use `SectionCardError` with `error`, `resource` and `onRetry` for a failed read.
  - `onOptionsLoaded` of the dynamic options field reports `failure: { error, retry }` instead of `error: string`.

- fe5dedc: Fix every Storybook accessibility violation in the components: `FormRow` gives its control an id and label automatically, scrollable `VirtualList` regions can be named and focused, the result viewer's text and tree views have accessible names and an empty value is no longer an empty tree, and the multi-type editor's format select is labelled.

  BREAKING CHANGES:

  - `PickableValue` no longer takes `tabIndex`. Pass `trigger: "inline"` for a value inside a row that manages focus itself (the result tree); the default `trigger: "button"` renders a focusable button as before.

- fe5dedc: Remove the deprecated `pillToneStyles` table and the `useAnimatedNumber` hook.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `pillToneStyles` or `useAnimatedNumber`. For status colours, map a `StatusPillTone` to its Porcelain status kind with `pillToneKind` and read `statusKindStyles[kind].text` / `.fill`, or render `StatusPill` / `StatusBadge`. `StatusPillTone` and `pillToneKind` stay. `neutralToneStyle` is also removed (see the sentence-case sweep changeset).

  Every core consumer now reads the Porcelain status tokens. Accent stripes that had already been flattened to a neutral rule are dropped where they carried nothing (public status page event cards, the automation run header). The status page's `severityStripeClass` helper is removed.

- fe5dedc: Porcelain: remove the aurora layer and glass effects.

  - The app shell renders on the plain `ground` colour with an opaque `surface` header (no ambient aurora blobs, glow grid, header shadow or backdrop blur).
  - Page headers no longer render the aurora-gradient icon or the gradient hairline; `PageHeader` / `PageLayout` `icon` is now optional and ignored (`leading` still renders before the title).
  - `TimeSeriesChart` draws a flat cobalt line over a 10% area tint and a muted p95 envelope; dashboard series use the categorical chart tokens only (no status hues), status colours use the Porcelain status tokens, and log levels map fatal/error to down, warn to degraded and the rest to muted.
  - Backdrop blur is gone from the command palette, the code editor's popout button, the search dialog footer and the dependency map (opaque `bg-card` panels instead). Violet / purple / teal literals are replaced with cobalt `link` or muted tokens (dependency handles and legend, API docs schema references, metric exemplar markers). The About hero is a flat bordered panel.

  BREAKING CHANGES:

  - `AmbientBackground` is removed from `@checkstack/ui` (no replacement: render on `bg-background`).
  - `PageHeader` no longer renders `icon`.

- fe5dedc: Sentence-case the remaining Title Case UI labels (dialog titles, buttons, form labels, card titles, assertion operators, command palette titles, notification action labels, health-check strategy names for log, metric and trace streams) and update the docs, e2e specs and unit tests that match on them. The Satellites settings section is titled "Satellites" instead of "Fleet". Check-location wording is consistent ("location", not "vantage point"). The status-model docs list the values that stay neutral (plugin runtime and core, queue pending, audit moderate and low, announcement scheduled and expired, info and monitoring). The leftover grey-stripe comments are removed.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `neutralToneStyle` (it was unused and carried the grey `bg-border` accent stripe class). The health-check strategy display names are now "Log stream", "Metric stream" and "Trace stream".

- fe5dedc: Porcelain foundation: new design tokens, Tailwind preset and self-hosted fonts.

  - Token values are defined once in `@checkstack/ui`'s `src/tokens/porcelain.ts` (light and dark) and rendered into `themes.css` (`bun run --filter '@checkstack/ui' generate:tokens`; a test fails on drift). A contrast test asserts every text token reaches 4.5:1 and every graphic / input token 3:1 on surface, ground and inset in both themes.
  - New token names: `ground`, `surface`, `inset`, `ink`, `ink-contrast`, `muted-ink`, `border`, `border-strong`, `input`, `link` (cobalt), `selection`, `hover`, `status-{up,degraded,down,maintenance,nodata,neutral}` with `-text` and `-foreground` variants, `chart-1..6`, `shadow-float`. Tailwind: `bg-ground`, `bg-inset`, `text-ink`, `text-ink-muted`, `text-link`, `bg-selection`, `border-border-strong`, `text-status-up-text`, `shadow-float`, `text-kpi`, `text-wall`, utilities `.numeric`, `.unit`, `.hatch`, `.focus-ring`.
  - New exports: `focusRing`, `porcelainTokens`, `porcelainCssVariables`, `contrastRatio`, and the `@checkstack/ui/tailwind-preset` theme (the frontend preset now re-exports it with its plugins).
  - Fonts: Atkinson Hyperlegible Next (UI) and Atkinson Hyperlegible Mono (identifiers, numbers, code - including the Monaco editor) are self-hosted from `@fontsource` (SIL OFL 1.1). The production build preloads only the latin 400 and 700 faces.

  BREAKING CHANGES:

  - Tokens change globally (there is no opt-in scope). Legacy names stay but are re-pointed: `--primary` is now ink (no longer violet), `--ring` is cobalt, `--accent` stays the neutral hover tint, `--info` / `--status-info` are neutral grey (never blue), `--success` / `--warning` / `--status-ok` / `--status-warn` use the AA text variants, `--surface-2` equals `--surface`.
  - The `aurora` colours (`--aurora-1..3`, Tailwind `aurora-*`) and the `.aurora-blob`, `.ambient-grid*`, `.aurora-icon-stroke` and `aurora-float-*` CSS are removed.
  - The preset overrides the type scale (`text-sm` 13/18, `text-base` 14/20, `text-2xl`/`text-3xl` 26/32), maps `font-semibold` to 700, clamps radius (`rounded` / `rounded-md` 4px, `rounded-lg` and larger 6px) and removes resting shadows (`shadow-sm`, `shadow`, `shadow-md` render nothing; `shadow-lg` and larger share one floating shadow). Every plugin built with `@checkstack/frontend/tailwind-preset` picks this up.
  - Density tokens are re-based on the 4px grid (`--d-row` 40/32px, `--d-card-r` fixed at 6px).

- fe5dedc: Porcelain status primitives and core component restyle.

  New components and hooks in `@checkstack/ui`: `StatusGlyph` (one shape per
  status: filled square, half-filled square, diamond, hatched square, dashed
  outline, two bars; plus `statusGlyphSvg` for non-React targets), the new
  `StatusBadge` (glyph + word, no tinted fill), `HeartbeatStrip` (status encoded
  as tick height, with `HeartbeatAxis`), `GraduatedScale` and `SloScale` (a flat
  graduated ruler), `SystemChip`, `FreshnessIndicator`, `KpiValue`, `CountPill`,
  `AppMark` (with `appMarkSvg` / `appMarkDataUri`), `useNow` (one shared ticker
  per interval) and `useDocumentStatusIcon` (live favicon and title prefix).

  Restyled to Porcelain: `Button` (ink primary, bordered secondary, 32px, 4px
  radius, new `destructiveSolid` variant; `destructive` is now outlined),
  `Card` (flat, no shadow, compact header/title/content padding), `Badge` (4px
  radius, coloured variants are text-only and deprecated), `Tabs` (underline
  tabs with a cobalt active underline, new `count` and `align` item fields),
  `PageHeader` / `PageLayout` (new `status` and `meta` props), `StatusPill`
  (glyph + word), `pillToneStyles` (no tinted fills, borders or stripes;
  deprecated), `DetailCard` (flat), `Alert` (flat, status border, no stripe),
  `Toast` (one floating surface, no coloured glows), `Dialog` / `Sheet` /
  `Popover` / `Tooltip` / `Select` menus (`shadow-float`, ink scrim, no blur),
  `Input` / `Textarea` / `Select` (32px, 4px radius, `border-input`),
  `ConfirmationModal` (no tinted icon circle; danger confirms with
  `destructiveSolid`) and `NotFound` (the app mark, no glow).

  BREAKING CHANGES:

  - `StatusBadge` has a new API (`{ status, label?, size?, bordered? }`). The
    old icon-chip component (`{ tone, icon, label }`) is gone: it was renamed
    to `StatusIconChip` during the redesign, which was removed again before 1.0.
    Use `StatusGlyph`, `StatusBadge` or `CountPill`.
  - Removed `StatusCard`, `MetricTile`, `AnimatedNumber`, `HealthBadge` (use
    `StatusBadge` with `healthStatusToKind`), `RadialGauge` (use `KpiValue` +
    `GraduatedScale` / `SloScale`) and `UptimeRibbon` (use `HeartbeatStrip`).
  - `confirmationVariantStyles` no longer has `iconBg` / `confirmClassName`, and
    `confirmButtonVariant("danger")` returns `"destructiveSolid"`.
  - `Button` `outline` is now an alias of `secondary`; `Card`, `Badge`, `Tabs`
    and `StatusPill` look different (flat, smaller, no fills).

- fe5dedc: Clearer failures, and small fixes to what plugins build on.

  - A failed database query is logged with its reason, and a rejected request names the field that was wrong.
  - A system's Overview no longer stays blank for eight seconds because of one card that does not report its state.
  - Switching the cache backend is saved before it takes effect, so a failed save leaves every server on the old one.
  - A readiness probe that hangs is reported as failed after five seconds.
  - The id of a request (`x-correlation-id`) follows it into other plugins. An id that is not a plain token of at most 128 characters is replaced.
  - Refreshing a read you may not see, or that is switched off, sends nothing.

  BREAKING CHANGES:

  - `instanceAccess: { by: "id", param }` is now `{ by: "id", idParam }`, the name every other mode uses.
  - `useInitOnceForKey` takes one object: `{ value, key, onInit }`.
  - `<Tip>` and `<TipBanner>` require `gate`.
  - `CORRELATION_ID_HEADER` is exported by `@checkstack/common`, not `@checkstack/backend-api`.
  - `enabled` of a gated query is a boolean; a function never worked.
  - A `clear` problem report no longer needs `severity`.

- fe5dedc: @checkstack/ui exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - Moved to `@checkstack/ui/host/vite-monaco`, which is for the platform only: `MonacoViteConfig`, `monacoViteConfig`.
  - Moved to `@checkstack/ui/host`, which is for the platform only: `SHELL_MAIN_ID`, `hasBreadcrumbTrail`, `porcelainTokens`, `useShowErrorDetails`.
  - No longer exported, because no plugin used them: `APP_TITLE`, `AccessDeniedPanel`, `CONNECTOR_SECTION_IDS`, `DISTRIBUTION_OTHER_ID`, `DialogOverlay`, `EDITOR_TYPE_LABELS`, `EXPRESSION_DELIMITER_ERROR`, `EditorSelection`, `ExprStage`, `FLEX_COLUMN_MIN`, `GLYPH_PARTS`, `GenerateTypesOptions`, `HeartbeatCounts`, `LaidOutDistributionSlice`, `MASKED_VALUE`, `MAX_MENTION_QUERY_LENGTH`, `MAX_VISIBLE_TOASTS`, `MIN_SECTIONS_FOR_INDEX`, `MarkdownAction`, `MentionQuery`, `MenuCloseContext`, `NO_VALUE`, `OWN_CONTROL_SELECTOR`, `PANEL_WIDTH_STORAGE_KEY`, `PLACEHOLDER_TEXT`, `PLACEHOLDER_URL`, `PlotBox`, `PopupPlacement`, `PopupPlacementInput`, `PorcelainPalette`, `QueryBoundaryState`, `SECTION_ROW_HEIGHT_CLASS`, `SERIES_TOKEN_ORDER`, `SHELL_BOTTOM_BAR_ATTR`, `SHELL_BOTTOM_OFFSET_VAR`, `SHELL_DESKTOP_QUERY`, `SHELL_FILL_HEIGHT_ATTR`, `SHELL_SCROLL_ATTR`, `SHELL_TOPBAR_ATTR`, `STATE_FOOTPRINT_CLASS`, `SheetOverlay`, `SheetPortal`, `StableKeyState`, `THIN_SPACE`, `TIMELINE_RAIL_LEFT`, `TIME_ZONE_STORAGE_KEY`, `TraceTree`, `TraceTreeNode`, `VariableRow`, `VariableSection`, `WaterfallRow`, `activeNowTickerCount`, `activeSectionAt`, `analyzeExpression`, `anchorScrollBlock`, `appMarkDataUri`, `appMarkSvg`, `applyMarkdownAction`, `applyMentionSelection`, `applyTableFilters`, `assignStableKeys`, `autoHeartbeatAxis`, `bandIndexAtX`, `barBudget`, `barSlots`, `brandIcons`, `breakAtGaps`, `buildTraceTree`, `buildVariableSections`, `buttonVariants`, `clampPercent`, `collectParentSpanIds`, `columnDerivedFacets`, `compareSortValues`, `composeDocumentTitle`, `computePopupPlacement`, `confirmButtonVariant`, `confirmationVariantStyles`, `connectorSectionDefs`, `connectorSetupIssues`, `connectorTypeAnchor`, `containsTemplateDelimiters`, `contrastRatio`, `controlHeightFor`, `controlHeightSm`, `copyText`, `countHeartbeat`, `countPillIsProblem`, `countPillText`, `defaultPickSentence`, `deriveClientFieldErrors`, `deriveFacetOptions`, `detailCardSurface`, `detectEditorType`, `detectTemplateContext`, `diffValues`, `displayVariableValue`, `downsampleM4`, `downsampleStacked`, `editorSaveState`, `envCompletionFields`, `extentOf`, `fieldLabel`, `filterParamKey`, `findExampleLabel`, `findMentionQuery`, `findSecretEnvSibling`, `flattenVisibleRows`, `formatClockParts`, `formatStepDuration`, `formatZonedClock`, `freshnessText`, `generateTypeDefinitions`, `getShellMain`, `groupNeighbours`, `hasActiveTableFilters`, `hasRowActions`, `heartbeatAriaSummary`, `heartbeatTickHeight`, `highlightsFromRules`, `integrationScriptContext`, `isConfirmPhraseSatisfied`, `isSameMentionQuery`, `isSaveShortcut`, `isScrollableOverflow`, `isShellPageScroll`, `isValidIanaZone`, `layoutDistribution`, `mayContainHtml`, `mergeCompletionFields`, `mergeOptionPages`, `moveAnnouncement`, `moveAvailability`, `moveItem`, `nearestIndexByFraction`, `nextOptionIndex`, `nextSegmentedSelection`, `normalizeTimeZonePreference`, `padRange`, `pageSizeOptions`, `parseFieldHelp`, `parseFormData`, `parseStoredReduceMotion`, `pointIndexAtX`, `progressPercent`, `projectSeries`, `resolveCompletionFields`, `resolveDensity`, `resolveDocsUrl`, `resolveHighlightedIndex`, `resolveIsLowPower`, `resolveLocalResources`, `resolveQueryBoundaryState`, `rowMatchesSearch`, `scaleLinear`, `schemaFieldAnchor`, `scrollEdges`, `scrollLeftToReveal`, `searchesOnServer`, `sectionOfAnchor`, `sectionOfFieldPath`, `segmentedFits`, `selectKeptPrevious`, `selectTriggerClass`, `selectVisibleToasts`, `serializeFormData`, `serverFieldIssues`, `serviceStyles`, `setDocumentIcon`, `setDocumentStatusPrefix`, `shortenAtWord`, `shouldBlockNavigation`, `shouldInitForKey`, `shouldSeedOnOpen`, `shouldShowSectionIndex`, `stackFractions`, `stateFootprintClass`, `statusSummary`, `stepHighlightedKey`, `storedSettingsSecrets`, `stripTemplateDelimiters`, `subscribeNow`, `subscribeTimeZonePreference`, `suggestOperator`, `summarizeCategories`, `timeZoneLabel`, `toAreaPaths`, `toMs`, `toPolylineSegments`, `toSortValue`, `useBarBudget`, `useFormHost`, `useStepPanelOpen`, `uses12Hour`, `usesTwelveHourClock`, `usualGap`, `variableTemplateText`, `verdictSentence`, `visibleProblems`, `waitForResolver`, `wheelToStripScroll`, `withFacetValue`, `withIndefiniteArticle`, `withQuery`, `withTitlePrefix`, `zoneAbbreviation`, `zoneOffsetMs`.
  - `jsonSchemaToTypeScript` is in `@checkstack/ui/type-definitions`, which loads no React. The entries under `@checkstack/ui/src/...` are gone.
  - Instead of `buttonVariants` use `<Button asChild>`, instead of `brandIcons` use `DynamicIcon`, instead of `copyText` use `useCopyToClipboard`, instead of `AccessDeniedPanel` use `AccessDenied`, instead of `resolveQueryBoundaryState` use `QueryBoundary`, instead of `resolveIsLowPower` use `usePerformance`, and instead of `subscribeNow` use `useNow`.
  - `generateTypeDefinitions` and `integrationScriptContext` are deleted: they described a script context the platform no longer passes. The automation editor derives its types from the automation.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Add helpers for bulk actions over more ids than one call takes (`chunk`, `runBulkAction`), and let the label of a system link be cleared.

  BREAKING CHANGES:

  - `LinksEditor` calls `onEdit` with `label: string | null`. Pass `null` on to remove the label.

- fe5dedc: Checkstack 1.0.0.

  The platform release (`@checkstack/release`, the Docker tag, About page and
  stamped SDK version) goes from 0.149 to 1.0.0. Every public package takes a
  major bump for the 1.0 release: packages on 0.x
  become 1.0.0, and the few packages already past 1.0 move to their next major.
  From here on the RPC contracts, `*-common` exports, extension points, slots,
  routes, GitOps kinds and the SDK follow semantic versioning and the API
  stability policy (per-plugin contract versions at `/api/<plugin>/v<N>/...` and
  `/rest/<plugin>/v<N>/...`, deprecation before removal, committed API
  snapshots).

  The breaking changes of this release are listed in the individual changesets
  and consolidated in the "Upgrading to 1.0" guide
  (`/checkstack/user-guide/installation/upgrading-to-1-0/`).

  This release fixes three bugs that every 0.x version has. The upgrade repairs
  what they left behind by itself:

  - With the BullMQ queue, failed background work was tried once and then dropped,
    and an event several parts of Checkstack waited for reached only one of them.
  - A secret inside a group of settings could be stored unencrypted and returned
    when the settings were read (the custom CA certificate of an LDAP sign-in, an
    early Vault credential, the backup of integration connections).
  - A plugin that changed its id started with empty tables next to its old data.

  BREAKING CHANGES:

  - Removed packages (no 1.0 release; stop depending on them): `@checkstack/infrastructure-common` and `@checkstack/infrastructure-frontend` are removed. The Queue and cache settings page lives in `@checkstack/queue-frontend` / `@checkstack/cache-frontend` (`/settings/queue-and-cache`); old `/infrastructure/config` URLs redirect.

- fe5dedc: Removes `StrategyConfigCard`: notification channels and sign-in methods now use the connector setup pages.

  BREAKING CHANGES:

  - `StrategyConfigCard` is removed from `@checkstack/ui`. Build connector settings with `ConnectorSetupLayout`, `useConnectorSetup` and `SchemaFormSections` instead.

- fe5dedc: `SettingsPageLayout` gains a structural `createAction` prop, forwarded to `PageLayout`: the page's "Create x" call to action goes there, and while an `EmptyState` with `ownsCreateAction` is mounted the header copy is hidden, so "Create satellite" appears once and returns as soon as the list has a row. Applied to Satellites, Announcements (the single button reads "New announcement"), provider connections, Installed plugins and Telemetry sources, replacing the local hacks the last two used.

  BREAKING CHANGES:

  - `SettingsPageLayout`'s `emptyStateOwnsActions` prop is removed (no deprecation). Move the create button from `actions` to `createAction` and set `ownsCreateAction` on the empty state that carries the same button.

- fe5dedc: Add the shared components the UI-kit consistency sweep needs, and extend existing ones so frontends stop hand-rolling them.

  New components: `RadioGroup` / `RadioGroupItem`, `OptionCardGroup` / `OptionCard` (single and toggle modes), `SearchInput`, `IconButton` (the one icon-only button API: sizes md, sm, xs), `CopyButton` and the `useCopyToClipboard` hook, `Kbd`, `CodeBlock` / `InlineCode`, `ProgressBar`, `Subheading`, `Panel`, `EmptyHint`, `DangerZone`, `Chip` (removable, toggle, dashed add) and `ListboxOption`.

  Extended: `FactList` (size, layout, columns, divided, mono, labelWidth, node labels), `Badge` (size, mono, truncate, as), `Button` (`size="inline"` for link-in-a-sentence), `DropdownMenuItem` (disabled, disabledReason, tone, dense, selected), `QueryErrorState` (compact), `Spinner` (icon, label), `SegmentedControl` (multiple, allowDeselect, wrap, count, icon), `Disclosure` (variant row, trailing), `Table` (density compact, bare), `BackLink` (asChild), `CopyableValue` (truncate, maxHeight, inline), `KpiValue` (size lg).

  Dates: `DateTimeText` gains modes `datetime-seconds`, `date` and `time`, a `liveMs` option, and always renders in the user's display time zone; the new `useDateFormatters()` hook returns the same formatters for strings (aria-labels, toasts). `formatDateTimeSeconds` is exported.

  BREAKING CHANGES:

  - `SegmentedControl` props are now a discriminated union (`multiple`, `allowDeselect`, or plain single). Pass the props of the mode you use; the plain single mode is unchanged.
  - `Fact.label` is a `ReactNode`. Give a fact with a node label a `key`.
  - `Badge` takes explicit props instead of extending `HTMLAttributes<HTMLDivElement>`. Pass `title`, `size`, `mono`, `truncate` or `as` instead of arbitrary div attributes.
  - `DropdownMenuItem` with `selected` renders `role="menuitemradio"` instead of `menuitem`.
  - `BackLink` renders `type="button"`; wrap a router link with `asChild` instead of nesting a `Link` in a button.
  - `CopyableValue` copies through `CopyButton`; its button accessible name is now "Copy <label>".

- fe5dedc: Folding is one feature of `SectionCard`, and a section that folds can always be unfolded and folded again. `SectionCard` gains `collapsible` (with `collapsed`, `defaultCollapsed`, `onCollapsedChange` and `summary`): the title becomes the one toggle button, with a chevron, a real `aria-expanded` and `aria-controls`, and focus stays on it. A folded section is just its header (the summary replaces the meta line). Home keeps the user's fold choices in a map the data never rewrites, so a refetch or a new attention state no longer undoes them, and a section can be folded even while Home is green.

  `@checkstack/ui` also adds `useDisclosure` and `Disclosure` (controlled or uncontrolled, always a way back to closed), `ClickableCard` (a named, focusable group; Enter and Space open it; nested controls keep their meaning) and `isOwnControl`. `DataTable`'s `onRowClick` no longer fires from a click on a link, button or field inside the row (nor from a portal'd menu), so rows need no `stopPropagation` wrappers. `PageLayout` gains `createAction` and `EmptyState` / `ListEmptyState` gain `ownsCreateAction`: while an empty state that carries the create call to action is on screen the header copy is hidden, so "Create X" is offered once (`useCreateActionScope` does the same for a section with its own header). The "More options" toggle of forms folds even when a hidden field has an error (it then says "Has errors"). A searchable options field is a combobox (`role="combobox"`, listbox of options), the action card's toggle label and state come from one value, and the triage table reuses the shared `isOwnControl`. The triage queue freezes each row's default expansion at first sight, so a refetch that moves the group count across the limit no longer flips rows nobody touched.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `CollapsedSectionRow` or `CollapsedSectionRowProps`. Render a `SectionCard` with `collapsible`, `collapsed`, `onCollapsedChange` and `summary` instead; it keeps the same footprint and its title is the toggle.
  - `HomeSectionContext` (`@checkstack/frontend-api`) changes from `{ collapsed: boolean; expand: () => void }` to `{ collapsed: boolean; setCollapsed: (collapsed: boolean) => void }`. Pass `collapsed` and `onCollapsedChange={setCollapsed}` to a collapsible `SectionCard`; a section no longer renders a separate collapsed row.
  - `HomeGetStartedView` (`@checkstack/tips-frontend`) takes `onCollapsedChange` instead of `onExpand`, and `DashboardAnnouncements` (`@checkstack/announcement-frontend`) takes `onCollapsedChange` instead of `onExpand`.

- fe5dedc: One look and one wording for actions, columns, search, settings forms and figures. New: `ActionIcon`, `SettingsSaveBar`, `kind` on row actions, `searchValue` and `identifier` on the name of a list, `count` on `DataTableFilterBar`, `note` and `variant="plain"` on `StatTile`. `DataTable` writes the search box, the filters, the count and the empty text from its `noun`. Every focusable element shows the same ring, and a switch that cannot be moved no longer looks like one that is off. A `SegmentedControl` that does not fit turns into a dropdown on touch screens too, also beside other controls in a row. `SettingsForm` no longer counts as edited when another section saves the same settings.

  BREAKING CHANGES:

  - `DataTable` takes `columns` as `ListColumns` only. The array of `DataTableColumn` with `renderMobileCard` is gone, and so is the type `DataTableColumn`. Saved sorts and filter links are kept by column id, so keep your ids.
  - `DataTable` has no `searchPlaceholder`, and a filter has no `anyLabel` or `filterAnyLabel`. The words come from `noun` and `label`; `DataTableFilterBar` needs `noun` too.
  - The name and status columns have no `header`. A row that shows the name of something else says so with `nameOf`.
  - `RowAction`, the actions of a list and the "..." menu take `kind` ("edit", "delete", ...), or `label` with `icon`. `RowAction` needs `name`, and its `label` is the bare verb. A menu item takes `disabledReason` instead of `disabled`.
  - `SearchInput` takes `what="systems"` instead of `ariaLabel` and `placeholder`; a tab of `StepTypePicker` takes `searchFor` instead of `searchPlaceholder`.
  - `SettingsForm` has no `saveLabel` and `SchemaForm` no `submitLabel`: the button says "Save changes". `EditorPage` takes `nextStepLabel`, only for a save that leads on to another step.
  - `Alert` colors an icon only inside `AlertIcon`.

- fe5dedc: Home is one list of what needs attention: an incident has one row, a system has a row when it has a problem of its own, worst first. What somebody is handling sits in the closed group "Being handled". The bar above says it in one sentence ("1 critical incident, 2 systems down"), and a critical incident outside your scope is listed too. Before the first system exists, one welcome card says how to start. "Snooze" is now "Remind me later". SLOs show the downtime that is left, on two lines on a phone.

  Changing the scope or a failed refresh no longer throws away what was opened below the list or loads everything again. A failed read says "Couldn't check, trying again".

  Wall screens grow with the width of the screen, show dashes instead of zeros until the first answer, and offer nothing to click. The list of wall links shows the name of the dashboard instead of its id, and a new link is shown once in the shared dialog.

  `DataTable` measures again when other rows are shown, so one long name no longer keeps a list narrow. New: `ShowMoreRow` and `PageLayout flushBottom` in `@checkstack/ui`, `useWallZoomStyle` in `@checkstack/frontend-api`, `TriageNoSystemsSlot` in `@checkstack/triage-common`, and `spanningIssues` in the answer of `triage.getIssues`.

  On a phone the bar with the sentence scrolls with the page instead of covering its top. An address opened in the same tab starts at the top, not at the scroll position of the page before it.

  BREAKING CHANGES:

  - The slot `HomeAttentionInsertSlot` (`core.home.attention-insert`) was removed. Contribute an issue through `triageIssueSourceExtensionPoint`, so it appears in the one list.
  - The metadata of a `WallLinkViewSlot` filler needs `TargetName`, a component that shows the name of a stored target. `onChange` of `TargetPicker` takes only `{ id }`.
  - `outsideScope` of `triage.getIssues` no longer counts systems whose only problems are listed in `spanningIssues`.
  - `SHELL_STICKY_TOP_CLASS` left the index of `@checkstack/ui`: write `top-[var(--shell-top-offset,0px)]`. `countGroupsByTone` left `@checkstack/triage-common`: use `countTones` with `groupTone`.

- fe5dedc: `ActionCard` keeps the name on its own line on a phone; the badge sits below it. New: `EditorSectionJump`, one "Go to section" button for the sections of a long editor on a phone, `warningAnchor` on `EditorSaveBar`, which turns the warning into a link to where it is solved, and `findFieldElement`. In a result, check items that failed for the same reason share one line ("All 5 requests failed: connection refused"), and only a rule that failed is marked as the one that decided. The step panel keeps its header in place on a phone.

  A result envelope can say that a rule comes from a check item's own settings (`derived`), how many check items ran (`itemCount`) and what several of them are called (`itemErrors[].itemNoun`).

  BREAKING CHANGES:

  - `ItemErrorsPanel` takes the `result` instead of `itemErrors`.
  - `describeStepBadge` and `StepBadgeDescription` are no longer exported. Use `StepBadge`.

- fe5dedc: A table filter can be a searchable list (`kind: "search"`), and a disabled filter shows its reason next to it. A `FactList` with a wide label column puts the label above its value on a phone. The result diff compares two runs in one sentence. While a tip banner is visible, the light bulbs of single tips stay away. Links inside the app no longer carry the "opens in a new tab" icon.

  BREAKING CHANGES:

  - `Pagination` requires `noun`, so a total never reads "3 items".
  - `TimingChange` is no longer exported, and `diffResultEnvelopes` returns no `timings`.

- fe5dedc: `Tabs` and `CountPill` can say what they count: `problemWord` shows "54 errors", `totalNoun` explains a plain total. `ShownOnceDialog` is wide when it holds snippets.

  `TestGlobalScope` in `@checkstack/test-utils-frontend` gives a page under test the time range and environment of the top bar.

  BREAKING CHANGES:

  - `DateRangeFilter` is one list with the ranges and the words of the top bar ("Last 24 hours"), plus a range of your own. `PRESETS`, `detectPreset` and `getPresetRange` use the short ids of those ranges, and `DateRangePreset` holds only the ranges code names itself.

- fe5dedc: One way to say that something could not be loaded, and one look of a page that is loading.

  - `QueryErrorState` says what failed ("Could not load the systems.") and one plain sentence. The raw text is under "Details", for signed-in people only. A refusal (403) shows "Access denied" with the way back and no button that cannot help. The button is "Try again". `title` replaces the whole title.
  - `ErrorDetailsProvider` and `useShowErrorDetails` decide who may read raw text. The default is nobody.
  - `LoadingSkeleton` and `QueryBoundary kind="table | cards | detail | form"` bring the loading frame. After three seconds it says "Still loading...". `StillLoading` adds that line to a frame of your own.

  BREAKING CHANGES:

  - `ErrorState` is removed. Use `QueryErrorState` for a failed read and `EmptyState` for something that does not exist.
  - The title of `QueryErrorState` gets "the" and a full stop: pass the bare name, for example `resource="systems"`.
  - "Retry" is now "Try again". Update tests that look for the button by its name.

- fe5dedc: Lists now look at their own width. Low-priority columns go first while the actions stay at the right edge, and below 900 px, or as soon as a list does not fit, every row becomes a card with its name, status, up to three facts, one labeled button and a "..." menu. A list never scrolls sideways.

  - `DataTable` takes columns by meaning: `columns={{ name, status, facts, actions }}` (`ListColumns`). The card comes from the same columns. A list without a name, or a fact without `priority` or `card`, does not compile. `teamColumn` and `timeColumn` cover the facts most lists share.
  - New props: `view` (the view switch, first in the filter row), `selection` (checkboxes in table and cards), `narrowed`, `noResultsHint` and `sortable`.
  - A filter that matches nothing says "No systems match" with "Clear filters", never "yet". The new `NoResultsState` shows the same outside a table.
  - Without a row and without a filter, the search box and the filters are gone.
  - A list sorts from two rows up, and cards can be sorted too.
  - `Pagination` shows the current page size even when it is not one of the offered sizes, and counts what it lists (`noun`).
  - `RowActionCluster` draws one primary action and a menu from data, the same in every list.
  - The body of a `Table` has its own background, so a page backdrop does not show through.

  BREAKING CHANGES:

  - `DataTable` needs `noun`: pass `noun={{ singular: "system", plural: "systems" }}`.
  - `noResultsState` is gone. The table shows "No systems match" by itself; use `noResultsHint` for one extra line.
  - The column field `desktopOnly` is gone. Use `priority: "low"`.
  - The "Clear" button of the filter row is now called "Clear filters". Change tests that look for the old name.

- fe5dedc: One row for every field, one way to report a problem, and opening a record changes nothing.

  - `FormRow` draws the label line, one sentence of help, the control and the error. `optional` puts a muted "Optional" after the label, `more` holds longer help behind the "i".
  - `DynamicForm` shows each problem at its field after a save attempt (`revealAllErrors`, set by `EditorSaveBar` on editor pages) or when the person changed and left the field. `onProblemsChange` reports every problem with the DOM id to jump to.
  - Defaults and constants of a schema go through `onDefaultsFilled`, never through `onChange`. `useEditorForm` has `fillDefaults` for it.
  - `EditorSaveBar` has a `publish` slot. A `SchemaForm` with a sticky save bar keeps the focused control above the bar, too, and several pinned bars on one page no longer undo each other.
  - `useEditorSections` fails in development when a section has no title, instead of naming it "this section".
  - `SecretEnvEditor` and `DurationInput` fit a 320 px phone.
  - An option card shows its badge beside the title, so the description keeps the whole width. A fixed connector type wraps its badge and button on a phone.
  - The text editor of a structured field says a problem once, with its place.
  - `Input` and `PasswordField` have `leadingIcon`, `SelectItem` has `description`, `SchemaForm` has `requireChanges`, and `useFormErrors` replaces the browser's own messages in hand-written forms.
  - Long options in a `Select` wrap and stay on the screen. Radio buttons look like checkboxes. An empty list says so in one line.

  BREAKING CHANGES:

  - `DynamicForm`, `PluginConfigForm`, `SchemaFormSections` and the `form` of `ConnectorSetupLayout` require `onDefaultsFilled`. Apply the function it passes to the draft and to the saved copy.
  - `showInlineErrors` is removed. Use `revealAllErrors`.
  - `FormRow` has no `help`. Use `hint` for one sentence and `more` for the rest.
  - `LabelWithHelp`, `resolveSchemaAnchor`, `schemaAnchorChain`, `shouldRevealIssues`, `nextRadioIndex`, `tabStopIndex`, `formatSecondsShort` and `formatTestDuration` are removed. Use `FormRow` with `more`, the `fieldId` of a problem, `formatDuration` from `@checkstack/common` and `testDurationNote`.
  - `DynamicForm` renders nothing for a schema without fields. Say so on the page if it matters.
  - The switch text of `ConnectorSetupLayout` is your `status.label`; there is no default.
  - The save button of `EditorSaveBar` in edit mode says "Save changes" unless you pass `saveLabel`. Update tests that look for it by name.

- fe5dedc: Charts that never hide data and stay readable for everyone.

  - New series palette: nine hues and ink, measured for light, dark and every kind of color blindness. Dashes make 40 series unique, and the line, legend and tooltip always match; bars and slices use the dash as a stripe pattern. "Other" has its own gray `--chart-other`.
  - A line breaks only where a gap is much longer than usual, so a metric with one value every five minutes is a line and not loose dots. A single sample is always a visible dot.
  - Any number of points draws: ribbons, strips, bars and timelines merge what does not fit (the worst status wins), and an empty chart says "No data".
  - Round axis steps per `unit` (bytes, seconds), a gutter that fits the time zone, areas that close at zero, and labels on every threshold line that keep off the data.
  - `SeriesLegend` shows whole rows, and "+N more" opens the full list.
  - `StackedTimeline` names its highest value and follows the display time zone.
  - `TraceWaterfall` gives every service of a trace its own color, marks failed steps with a glyph, keeps step names readable on a phone and shows fewer time labels there.
  - Stronger loading blocks (`--skeleton`), quiet status ticks with at least 3:1 (`--status-up-quiet`, `--status-paused-quiet`), long `StatTile` values wrap, and `DateTimeText` has a `datetime-ms` mode.

  BREAKING CHANGES:

  - `StackedTimeline` needs `unit`, the singular noun of what it counts (`unit="run"`).
  - `TraceWaterfall` takes `maxHeightClassName` instead of `heightClassName`.
  - The "Other" slice of `DistributionBar` is labeled `Other (N)`.
  - `--chart-1` to `--chart-10` have new colors. Use `seriesStyle({ index })` and pass on its `dash`.
  - `serviceColorIndex` and `SERVICE_PALETTE_SIZE` are removed. Use `serviceStyles({ spans })`.

- fe5dedc: The page frame is one set of parts with one order: name, status, facts, main button, further buttons, star, "...". New: `NotFound` with `subject` and `backTo`, `PageNotFound`, `PageBleed` (a block that runs to both edges of the page without making it wider), `SettingsLink` (the name of a settings page as a link), `usePageCreateAction` (a tab puts its button into the page header), `moreActions` on `PageLayout`, and `status` with the object's own word. Pages no longer scroll sideways on a phone, long names wrap, and there is no empty row above the title. A phone shows one link back to the parent instead of a shortened breadcrumb.

  The freshness text looks only at the data the page uses now. When one part failed it says "Some data could not be loaded" and offers "Try again" instead of "Live". A page whose object is missing shows no star and no freshness.

  BREAKING CHANGES:

  - `NotFound` takes `subject` and a required `backTo` instead of a free title and text. It replaces the page: render it instead of `PageLayout`, not inside it. Use `PageNotFound` for an unknown address.
  - `PageLayout` takes `allowed` only together with `loading`.
  - `AccessDenied` takes `pageTitle`, `reason` and `ask`. `describeWhoCanOpen` from `@checkstack/common` gives the texts.
  - The slot `core.shell.breadcrumb.actions` is now `core.page.actions` (`PageActionsSlot`), drawn in the title row.
  - `SectionCard` and `SectionHeader` take no icon.
  - `SettingsPageLayout` has two widths, `form` (default) and `table`.

- fe5dedc: Links, touch size and the small parts of the UI kit.

  - Links look like links without hovering: `linkClass` is blue and always underlined, and `Button variant="link"` and `Markdown` use it.
  - Controls give a finger at least 44 by 44 px where the pointer is a finger. The desktop layout does not change. New: `touchTarget`, `touchTargetHeight`, `touchHitArea`.
  - New `DeleteIconButton`, `trailingIcon` on `Chip` and `visibilityLabel`.
  - `Toggle` has the same colors in both themes, without green.
  - `Tabs` shows its scroll arrows when a label or count grows later.
  - A running step has its own mark in `StepBadge`.
  - A destructive `IconButton` is red. It was gray.
  - The code editor uses the app's colors in both themes, and its Expand button no longer covers code.
  - The history of a status update shows words for the status and the audience.
  - Long words wrap at a space where they can (`[overflow-wrap:anywhere]` in place of `break-all`).

  BREAKING CHANGES:

  - `StatusPill` is removed. Use `<StatusBadge status={status} size="sm" label="..." />`.
  - `StatusUpdateTimeline` requires `renderStatusBadge`.

- fe5dedc: One way to write a time. "5 min ago" in tables and labels and "5 minutes ago" in sentences come from one formatter that never counts seconds, durations read "1 min 30 s" everywhere, file sizes say KB and MB, and every time follows the viewer's 12 or 24 hour clock, in charts and in the time field too.

  New in `@checkstack/ui`: `OnOffBadge` (On or Off, never green), `NoValue` (a word, or a hyphen that a screen reader can read) and `formatMeasuredValue`. New in `@checkstack/common`: `GLOSSARY` with `forbiddenWordsIn`, `requiredMessage`, `loadErrorText`, and `MeasuredValue` with `measuredValueText` for a value that is stored with its type.

  BREAKING CHANGES:

  - `formatCompactAgo` and `formatCompactSpan` are gone from `@checkstack/ui`. Use `formatRelativeTime`, with `{ style: "long" }` in a sentence, or `formatDuration` for a length of time.
  - `formatRelativeTime` takes `{ style, now }` as its options.
  - `InstanceScopeBanner` is gone. Say in the text of the page that the numbers come from one server.
  - The compact style of `formatDuration` writes "1 min 30 s", not "1m 30s".

- fe5dedc: A failed script test always says "Failed", and wide content stays inside its box on a phone.

  - `ScriptTestPanel` shows "Failed" for an exit code other than 0, also when the result has no `error`. Before, it said "Passed".
  - `ActionCard` moves its controls under the title on a narrow screen. Before, they covered the title and ran out of the card.
  - `MenuList` goes around the `DropdownMenuItem`s of a popover: screen readers announce a named menu, and the arrow keys, Home and End move in it.
  - `LoadingSpinner` and a `QueryBoundary` without `kind` tell screen readers "Loading".
  - Options of `Select`, `SuggestInput` and `ResourcePicker`, the rows of `VariablePicker`, the calendar of `DateTimePicker` and the names in a list are large enough for a finger. A day in the calendar is announced with the number it shows.
  - A control you tab or jump to in an editor no longer lands under the save bar. A pinned bar of your own does the same with `useShellBottomBar`.
  - `Stepper`, `SchemaViewer`, `DistributionBar` and `KpiValue` break long words and numbers instead of growing wider than the page.

  BREAKING CHANGES:

  - `ScriptTestPanel` has no `toEnvelope`, `outcomeNote` and `onPick` any more. Nothing used them. Show a result of your own with `ResultViewer`.

- fe5dedc: Every question a page asks comes from a helper, so its words cannot differ from page to page.

  - `confirmAction` knows more actions: `approve`, `link`, `invite`, `lower`, `stopTrusting`, `markVerified`, `pause`, `leaveUnfinished`, `closeUncopied`, `upgrade`, `downgrade`, `reinstall` and `sendDestructive`.
  - `actionWording` is exported for a dialog that has its own body.

  BREAKING CHANGES:

  - `useConfirm()` returns only `confirmDelete`, `confirmAction` and `confirmDiscard`. The free-form call `confirm({ title, description, ... })` and the types `ConfirmFn` and `ConfirmOptions` are gone. The type is now `ConfirmHelpers`.
  - `useUnsavedChangesGuard` has no `prompt`. Pass `unfinished: { name, effect }` when everything is saved but a last step is open; otherwise pass nothing.
  - `useUnsavedChanges` has no `message`, and `DEFAULT_DISCARD_MESSAGE` is gone.
  - `shownOnceCloseQuestion` is gone; `ShownOnceDialog` asks by itself.
  - `ConfirmationModal` has no `confirmPhraseLabel` and no `confirmPhrasePlaceholder`: the instruction reads the same everywhere.
  - `groupNeighbours` is now `groupNeighbors`.

- fe5dedc: Dashboards moved to `useUnsavedChangesGuard`, so the older hook has no user left.

  BREAKING CHANGES:

  - `useUnsavedChanges` and its types `UseUnsavedChangesOptions` and `UseUnsavedChangesResult` are gone. Use `useUnsavedChangesGuard({ dirty })` with `EditorSaveBar`, which also asks before a navigation inside the app.

  Charts on a wall screen that is zoomed or scaled fit their panel; before, the newest values were cut off on a TV.

- fe5dedc: 1.0 sweep of the plugin-author API (foundation packages): removes every deprecated or compatibility surface, narrows the package `exports` maps, closes Storybook gaps and brings the plugin scaffold in line with the final APIs. Call sites in the in-repo frontends and backends are updated.

  BREAKING CHANGES:

  - @checkstack/frontend-api: removed `PluginRoute.title` (the page name comes from `route.ia.label` on the `RouteSpec` in `*-common`).
  - @checkstack/frontend-api: removed `PluginRoute.standalone` (use `chrome: "none"`) and the derived `AppRoute.standalone` (read `AppRoute.chrome === "none"`), plus `AppRoute.title`.
  - @checkstack/frontend-api: removed `NavGroups`, `NavGroupName` and `legacyNavGroupToIaNode`, and the runtime mapping of a leftover `nav.group` / `nav.label` / `nav.order` to an IA node. A route without `ia` is no longer placed in the sidebar (`bun run check:ia` fails); declare `ia` on the `RouteSpec`.
  - @checkstack/frontend-api: removed the `NavEntry` type alias (use `NavPresentation`) and `isScopePaused` (use `!isRelativeTimeRange({ range })` together with your explicit pause flag).
  - @checkstack/frontend-api: `package.json` now has an `exports` map (`.` and `./package.json`); deep imports of internal files are no longer resolvable.
  - @checkstack/ui: removed the `success`, `warning` and `info` variants of `Badge` (use `StatusBadge` for a status, or the `secondary` / `outline` variants for a plain label).
  - @checkstack/ui: removed the ignored `icon` prop from `PageLayout` and `PageHeader`.
  - @checkstack/ui: removed the ignored `surface` prop from `DetailCard`, `DetailCardProps` is now plain `HTMLAttributes<HTMLDivElement>`, and removed the duplicate export `detailCardSurfaceFlat` (use `detailCardSurface`).
  - @checkstack/ui: removed `manualLowPower`, `toggleManualLowPower` and `setManualLowPower` from `usePerformance()` (use `reduceMotion` / `setReduceMotion`).
  - @checkstack/ui: `chartCardChromeClass` no longer takes an options argument; call it as `chartCardChromeClass()`.
  - @checkstack/ui: removed the `surface-2` colour token, the `--surface-2` CSS variable and the `bg-surface-2` / `surface.2` Tailwind class (use `surface`, which it always equalled).
  - @checkstack/ui: the `exports` map no longer exposes `./src/*`; only `./src/fonts.css`, `./src/themes.css`, `./src/vite-monaco`, `./src/components/CodeEditor/generateTypeDefinitions`, `./code-editor`, `./tailwind-preset` and `./package.json` resolve.
  - @checkstack/backend-api: removed `RouteOptions`, `getAggregatedFields`, `isChartMeta`, `validateRouter`, `isColorSchema`, `isHiddenSchema`, `isTemplatableSchema` and `getOptionsResolverMetadata`.
  - @checkstack/backend-api: `createMockRpcContext` is no longer exported from the package root (which pulled `bun:test` into the production entry point); import it from `@checkstack/test-utils-backend`.
  - @checkstack/backend-api, @checkstack/cache-api, @checkstack/cache-utils, @checkstack/test-utils-backend: `package.json` now has an `exports` map (`.` and `./package.json`, plus `./test-utils` on backend-api); deep imports of internal files are no longer resolvable.
  - @checkstack/common: removed `ChartMetaAnomalyEnabled` (narrow against `ChartMetaAnomalyNumeric | ChartMetaAnomalyCategorical`), `ExtractOperationType`, `InferProcedureMetadata`, `isMentionHref` (use `parseMentionHref`), `assertValidPluginId` and `isStatusKind`.

  Scaffold changes (`create-checkstack-plugin` / `@checkstack/scripts`, not breaking for existing plugins): the scaffolded contract renames `getItems` to `listItems` (paginated: `limit` default 50 max 200, `offset`), declares `meta.ai` on every procedure and throws `NOT_FOUND` as an `ORPCError`; the scaffolded frontend drops `title` and the `PageLayout` `icon`. The scaffolded standalone root now pins `@checkstack/eslint-plugin` at `^1.0.0` (was `^0.1.0`).

  Also: every exported `@checkstack/ui` component now has a Storybook story (new stories for `CardHeaderRow`, `TableFooter`, `SearchShortcutHint`, `ReferencedItems`, `SystemMultiSelect` and `TemplateInput`) and every story file carries the `autodocs` tag; the backend services guide gains a complete `coreServices` reference.

- fe5dedc: One public id schema, and one status vocabulary in the UI kit.

  Every id in a public contract input is now `ResourceIdSchema` from `@checkstack/common` (a non-empty string of at most 255 characters, `MAX_RESOURCE_ID_CHARS`). The per-package id schemas and ad-hoc `.max(200)` / `.max(255)` / `.max(300)` bounds are replaced, and a repo-wide test (`scripts/id-bounds.test.ts`) fails when any contract input accepts an unbounded id. The in-repo frontends move from the removed tone vocabulary to the status model (`StatusKind` / `StatusOrNeutral`) with unchanged visuals.

  BREAKING CHANGES:

  - @checkstack/common: removed `idSchema` and the `Id` type; use `ResourceIdSchema`.
  - @checkstack/telemetry-common: no longer re-exports `ResourceIdSchema` / `MAX_RESOURCE_ID_CHARS`; import them from `@checkstack/common`.
  - Every id input (`id`, `ids`, `*Id`, `*Ids`) is limited to 1-255 characters. Where a contract allowed up to 200 characters the limit is loosened to 255; an empty or longer id is rejected with `BAD_REQUEST`.
  - @checkstack/ui: removed `StatusPillTone`, `pillToneKind` and `StatusTone` (`ok`, `warn`, `down`, `unknown`, `info`). `StatusPill` takes `status: StatusOrNeutral` instead of `tone` (`ok` -> `up`, `warn` -> `degraded`, `down` -> `down`, `unknown` -> `nodata`, `info` -> `neutral`), and a `DataTableFacetOption` colours its pill with `status?: StatusKind`.

- fe5dedc: Slot contracts are frozen for 1.0: slots live in the owning `*-common` package, ordering has one vocabulary, authoring helpers mint ids one way, and options resolvers return pages.

  BREAKING CHANGES:

  - `HealthCheckDiagramSlot`, `HealthCheckDiagramSlotContext`, `TypedAggregatedBucket`, `createDiagramExtensionFactory` and `diagramMatchesStrategy` moved from `@checkstack/healthcheck-frontend` to `@checkstack/healthcheck-common` (no re-export).
  - `SubjectKindSlot`, `SubjectKindMetadata`, `SubjectKindRenderer`, `FollowDetailsSlot`, `followDetails`, `FollowDetailsMetadata` and `FollowDetailsComponent` moved from `@checkstack/notification-frontend` to `@checkstack/notification-common`. `SubjectKindRenderer.label` is `Text`, its `icon` is a component taking `className`.
  - `TeamDetailSectionsSlot`, `TeamDetailSectionContext`, `SignInMethodSlot` and `SignInMethodContext` moved from `@checkstack/auth-frontend` to `@checkstack/auth-common`.
  - Ordering: `priority` is `order` (lower first) in every slot metadata type (`SlotOrdering`); `rank` is `precedence` (higher wins) in `ResultViewerSlot` metadata; `SystemActionMetadata.priority` is split into `order` (menu position) and `precedence` (primary candidate, higher wins). Every metadata type now extends `SlotOrdering`.
  - `defineStatusWidgetRenderer`, `defineStatusWidgetEditorPart`, `defineDashboardDataSource`, `defineDashboardVisualization`, `defineProblemEvidenceRenderer` and `defineFlowNodeEditor` take `scope: extensionScope(pluginMetadata)` (a local id; the scope prefixes it with the plugin id) instead of `pluginMetadata` / a full id / positional arguments. `defineProblemEvidenceRenderer({ scope, kind, component })` mints `<pluginId>.problem-evidence.<kindId>` (it was `problems.evidence.<kindId>`).
  - `StatusWidgetManageLink.label` and `DashboardVisualizationMetadata.newPanelTitle` are `Text`.
  - Options resolvers return `OptionsPage` (`{ items, nextCursor?, truncated? }`) and receive `query`, `cursor`, `limit` and `signal`; the `@checkstack/ui` `OptionsResolver` takes an optional request and may return an array or a page. Pickers search on the server for a partial list and offer "Load more".

### Minor Changes

- fe5dedc: `DataTable` gains `fixedLayout`, which sizes columns from each column's `headClassName` width instead of the cell contents, so tables stacked one per group line up. The automations list uses it, so its columns no longer change width from one group to the next.
- fe5dedc: The "Script safety" page keeps your unsaved changes when it loads its data again in the background, for example after a package security check or when the network is back.

  For plugin authors: `@checkstack/ui` exports `followLoaded`, which updates a form after its stored value changed and keeps the edited fields.

- fe5dedc: The automation editor no longer loses edits:

  - A save from the YAML mode that is blocked keeps the YAML you wrote, and placeholders you filled in there count as filled in.
  - The settings under "Advanced" are saved from the YAML mode too, and Discard goes back to the last saved version.
  - What you change while a save runs stays marked as unsaved. A new automation cannot be changed while it is created.
  - Clearing the description clears it (`updateAutomation` takes `description: null`).

  "Run now" starts the trigger you chose, also when the triggers have no ids.

  `useEditorForm`: `markSaved(value)` takes the value that was sent.

- fe5dedc: An answer of the assistant no longer loads images from other servers by itself. An image shows as a link you can open.

  `Markdown` and `MarkdownBlock` take `images="link"` for text that nobody in your team wrote.

- fe5dedc: Config forms save what you see:

  - Form data bodies keep `{{ }}` templates, and their values are encoded when the request is sent, with the new template filter `urlencode`. A template saved in the form data editor before was sent as plain text: open the step or check and change the body once to repair it. Update your satellites before you change the form data body of a check that runs on them: an older satellite does not know the filter. A body such as `progress=100%` no longer breaks the form.
  - The JSON, YAML and XML editors insert template references that exist when the automation runs (`artifacts.x`, not `artifact.x`).
  - JSON that does not parse, or has the wrong shape (a number where a text belongs), blocks the save instead of quietly keeping the old value.
  - Several ids can be typed with commas into a resource field whose picker is not loaded.
  - A choice that depends on another field (a Jira project of a connection) is cleared when you change that field and the new list does not have it.

  `JsonField` takes `onInvalid` and `storedSecretPaths`, `DynamicOptionsField` takes `allowsUnlisted`.

- fe5dedc: An open editor stays on the page when a background refresh fails, for example while the server restarts. It was replaced by an error before, and what you had typed was lost. The same holds for the settings of a system and of a log, metric or trace stream, for a half-written update of an incident or maintenance, for a secret you are replacing, and for a dependency you are editing. The page says that what it shows could not be refreshed and offers to try again.

  What you type in the settings of a system or in your profile while a save is running stays an unsaved edit. It was thrown away or shown as saved before.

  Plugins: set `keepOnError: true` next to `gcTime: 0` on a read that seeds a form. `useEditorForm` does it for you. The failure of the last refresh stands in `refreshError` of the ready read. `QueryBoundary` shows it; elsewhere use the new `RefreshFailedNotice` of `@checkstack/ui`.

- fe5dedc: Date and time fields show and take times in the display time zone you chose under **Settings > Personal > Appearance**, and name that zone. They used the browser's zone before, so a maintenance window or an on-call override planned in another zone was saved for the wrong time. If your display time zone differs from your browser's, check windows and overrides you planned that have not started yet.
- fe5dedc: Holding or double-pressing Ctrl/Cmd+S on a "New ..." page creates one record, not several.

  `useSaveShortcut` needs a `pending` value: whether a save is running, the same value the save bar gets.

- fe5dedc: Some fields changed what you typed while you typed it:

  - The value of a health rule takes decimals. Typing 99.9 stored 999.
  - The phrases of a spoken answer can hold spaces and commas.
  - A numeric condition of an automation stays "below" while you replace its number.

  `useTextDraft` keeps the typed text of an input whose stored value is a number or a list.

- fe5dedc: Administrators can disable and enable user accounts. A disabled account cannot
  sign in by any method, and its sessions, API tokens and connected AI tools stop
  working at once. They can also see and revoke another user's API tokens. Both
  are recorded in the identity audit log. `getUsers` leaves disabled accounts out
  unless `includeDisabled` is set.
- fe5dedc: Add `FieldHelp` and `LabelWithHelp`: a small "i" toggletip next to a field label that opens a short popover with a summary, details, an example and a docs link (keyboard accessible, no animation in low-power mode). `DynamicForm` renders it for any field that declares the new `x-help` schema extension, and `configString({ "x-help": { ... } })` carries it through `toJsonSchema`. Fix the expression field hint so `{{ }}` never wraps apart, and add a one-click "Remove them for me" fix when `{{ }}` is typed into an expression.
- fe5dedc: The phone call assistant answers faster and tells the right time.

  - It reads the situation of the system, the problem and who is on call before it answers, so most questions take one model request. A read tool takes part by declaring `callAssistantFacts` in its `ai` metadata.
  - It is told the current time, and lookup results say how long ago something happened and the local time of the person called. Set your time zone in the phone channel settings.
  - It no longer adds "Anything else?" to an answer that ends with a question, and it says statuses in natural words.
  - A notification can carry `references` and a `timeZone` for channels that look things up.

- fe5dedc: Chart review. `TimeSeriesChart` now draws round y ticks and a local-time x axis, shows a legend when it has a second series, draws a lone sample as a dot, and takes `integerTicks` and `formatTooltipY`; it no longer clips negative data. New `formatMetricUnitValue` scales ms/s/bytes and compacts counts, and the health-check tiles, metric, log-pattern and latency charts use it (125000ms reads 2.1min). `Sparkline` strokes are true screen pixels and a single sample renders. `StackedTimeline` gains a legend and date-only tooltips for day buckets. The SLO availability trend moves from Recharts (spline + gradient) to the shared honest chart and drops the `recharts` dependency; the dashboard time-series panel uses straight segments instead of monotone splines. Storybook gains edge-case stories for every chart and the automatic health-check tiles.
- fe5dedc: Charts follow-up. `@checkstack/ui` gains `MultiSeriesChart` and `SeriesLegend` (any number of series, lines/areas/bars/stacked, threshold lines and bands, hover crosshair with a value-sorted tooltip, drag-to-zoom, one `<path>` per series with M4 decimation of huge series), a ten-hue categorical palette (`--chart-7..10`, `seriesStyle`, dashes past ten series) and `formatShare` (a non-zero share is never "0%"). The dashboard time series panel moves off Recharts onto it: round y ticks and round time ticks, a swatch per legend row and a keyboard-operable legend (buttons with `aria-pressed`, Show all). Health-check distribution tiles show the mini bar when collapsed, use thousands separators and `<0.1%`, and boolean tiles read "Yes · 98% of the time". The SLO trend gets a taller chart and a target label that stays readable over the line. Metrics signals charts format values with the metric unit. A display time zone (local, UTC or a named zone) applies to chart axes, tooltips and the shared date formatters (`useTimeZonePreference`, `TimeZoneBoundary`, `formatChartTimestamp`); the zone is named on every time axis.
- fe5dedc: A contributed field renderer can change its siblings in the same update: `FieldRendererProps.onFormChange({ patch })` replaces several top-level fields of the form at once (so a renderer that keeps a derived field in step no longer drops an edit by calling `onChange` twice), and `FieldRendererProps.secretNames` lists the stored secrets the host knows. `StepPanelLayout` takes `dockMinWidth` for an editor nested in a page that already has columns. The step card header no longer grows past its card on a narrow screen (the Move and menu buttons were cut off).

  A field renderer can also report problems the schema cannot express with `FieldRendererProps.reportIssues`: while any are reported the form is invalid (`onValidChange` is false and Save is blocked), in `DynamicForm` and `SchemaForm`. `FieldRendererProps.completionProvider` hands the host form's template completion (`environment.*` and so on) to a renderer's own template inputs, and `TemplateValueInput` takes an `inputRef` so a caller can read the caret.

- fe5dedc: `ResultViewer` draws captured pictures (binary `image/*` body sections) as one labelled strip with a lightbox instead of a hex dump per picture. New `createFlowCompletionProvider` and `envCompletionFields` (moved here from the HTTP flow editor): the `${{ steps.<id>.<name> }}` / `${{ env.<NAME> }}` completion for any step editor, merged with the host form's own template completion.
- fe5dedc: Button groups sit on the same line as the search box, dropdowns and switches beside them, in every filter row. The view switch of a list has the same height as the other controls of its row, and the endpoint filters of the API reference use the shared filter bar.

  The button beside the package fields, the chat account field and the call flow steps is on their line too. A filter with a deselectable choice, such as the health filter on Home, wraps on a narrow phone instead of being cut off. `FormRowAction` puts a button on the line of the fields before it.

- fe5dedc: One copy of every shared module: `VisibilityBadge` moves to `@checkstack/ui`, the ingest response builders (`jsonResponse`, `badRequest`, ...) to `@checkstack/ingest-utils`, the stream environment check to `catalogEnvironmentExists` in `@checkstack/catalog-common`, and the late-bound hook pattern to `createLateBoundHook` in `@checkstack/backend-api`.
- fe5dedc: Data tables no longer squeeze their columns on narrow screens. A `DataTable` column declares its width as data (`width: "14rem"`) instead of a `w-*` class, and the table derives a minimum width from it: declared widths plus at least 12rem for every flexible column. Below that width the table scrolls sideways. This covers fixed-layout tables and tables with a truncating column, which could otherwise collapse a column to one word per line or to nothing. On the automations list, the Triggers, Mode and Updated columns now show from `md` up.
- fe5dedc: `DialogContent` gains `flush` for edge-to-edge dialogs. It drops the padding and the body's focus-ring gutter, which previously hung outside a `p-0` dialog. The automation Add trigger / Add step dialog no longer resizes when a long event description is highlighted (the list and the detail pane each scroll inside a fixed-height row) and no longer scrolls sideways. The command palette and the dashboard panel editor no longer clip 8px off each side of their content.
- fe5dedc: Config forms show the "A value is stored" state for secrets at any depth: in groups, list items, record entries and variants. The state follows a list item that moves, and disappears where saving a blank field would not keep the secret. A record of secrets is edited with one masked field per entry instead of a JSON editor. The AI confirmation card hides a secret in every variant of a config.
- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: Polish the remaining editor and dialog error handling.

  - `SchemaForm` takes an optional `formId`, set as the `id` of its `<form>`. A submit button outside the form (a dialog footer with `saveBar="none"`) submits it with `<Button type="submit" form={formId}>`, running the form's validation, and Enter in a single-line field submits as in any form.
  - The shared create-stream dialog (log, metric and trace streams) submits through `formId` instead of a manual Enter handler.
  - Adding a user no longer shows a failure toast on top of the inline error in the dialog.
  - Rotating a secret and saving its rotation policy show a failure inside the dialog instead of a toast; the error clears when the dialog closes.
  - The GitOps provider editor's blockers jump to the nested field that is invalid (or its nearest rendered parent) instead of the top-level field.
  - The docs index reflects the `formId` note on the forms and fields page.

- fe5dedc: Add `FactList`: a compact label/value `<dl>` that skips falsy entries, usable on any surface. Replaces `EvidenceFacts` from `@checkstack/problems-frontend`.
- fe5dedc: Add the shared field system for config forms.

  - `@checkstack/common`: `field.*` builders (`text`, `textarea`, `number`, `percent`, `boolean`, `color`, `duration`, `enum`, `secret`, `code`, `keyValue`, `resource`, `options`, `custom`, `ui`) that attach labels, sections, More options, order, labelled enums, placeholders, examples and help to plain zod schemas; `defineForm` for sections and a summary line; duration helpers (`formatDuration`, `parseDurationLiteral`, `storedDurationToMs`, `msToStoredDuration`, ...) so `field.duration({ storedAs })` edits existing stored values without a data migration; `defineFieldKind`, `defineOptionsResolver`, `defineConfigRegistry` and the `registryConfig` contract marker.
  - `@checkstack/frontend-api`: the typed, ranked `FieldRendererSlot` (`defineFieldRenderer`), the `OptionsResolverSlot` (`defineOptionsResolverExtension`) and `useOptionalApi`.
  - `@checkstack/ui`: `SchemaForm` (error summary on submit, inline errors after the first submit then live, format errors on blur, sticky save bar, More options that lists changed values and opens on an error), the caller-scoped `ResourcePicker`, `FormHostProvider` for host values, and a unit-aware `DurationInput` with presets, a custom value and min/max validation. `DynamicForm` renders the new hints too and keeps its API.

- fe5dedc: Small layout fixes in shared components.

  - `Pagination`: on a phone "Page 9 of 24" stands between the arrows. The numbers were wider than the screen, so the page moved sideways.
  - `CountPill` and tab counts say what they count, for example "2 failing", instead of a fraction such as "2/5". `problemWord` sets the word.
  - `RowActionCluster`: two buttons in a table row stay side by side.
  - `Disclosure`: a long label and its summary wrap as two units instead of breaking the summary.
  - `PageHeader`: a page whose only action is the "..." menu shows it next to the title on a phone, not in a row of its own.

- fe5dedc: A page you may not open offers a way back, like a page that does not exist: a button to the page above it (when you may open that one) and one to Home. `PageContextValue` has the new optional `parentPage` (`ParentPage`: label, address and gate) for it.
- fe5dedc: One inline error model and caller-scoped pickers across the editors.

  - Incident and maintenance editors pick affected systems with the caller-scoped `ScopedResourcePicker`; the maintenance editor gains a duration field that keeps start and end in step. Save errors show in the dialog.
  - Catalog system, group and environment editors show name, custom field and save errors inline; custom fields use the shared `KeyValueEditor`, and the contact user picker searches the directory instead of listing every user.
  - Satellite create and edit dialogs validate inline against the contract schemas (now exported from `@checkstack/satellite-common`), and the offline tolerance is a `DurationInput` with presets.
  - `KeyValueEditor` takes `keyLabel`, `valueLabel`, `addLabel` and `emptyText`, labels each row for screen readers, and marks a duplicate key inline.
  - The skill editor shows missing fields inline instead of in a toast.

- fe5dedc: A text field whose `FormRow` shows an error now gets the red border and `aria-invalid` by itself. Before, only password fields and generated forms did.
- fe5dedc: Secrets backends are a registry with their own connection forms. Each backend registers:

  - a label and a description;
  - optionally, a `config` with a zod form (credentials as `field.secret`).

  The storage settings drawer renders the chosen backend's form, and the platform packages no longer know about any concrete backend. The Vault form (address, mount, namespace, auth method, role, auth mount and credential) now lives in `secrets-backend-vault`.

  Contract changes:

  - `getBackendConfig` returns `backends` (with `configured` and `configSchema`) and, for managers, `configs` (stored values and `storedSecretFields`, never a credential).
  - `setBackendConfig` takes `{ activeBackend, config? }`, validated against the backend's form, with every issue reported on its field.
  - `testBackend` with a `config` is a dry run that tests the draft without saving it.
  - Stored backend config is unchanged.

  `@checkstack/ui` adds `prepareConfigSubmit` and `configSaveErrors` for editors that render a server-served config form.

- fe5dedc: Add shared form primitives to `@checkstack/ui`: `NumberInput` (a text input with numeric keyboard that commits on blur or Enter, with bounds, integer mode and a unit suffix) and `FormRow` / `FieldGroup` (a labelled row with hint and inline error, and a titled group).

  The dashboards panel editor and the built-in visualization option editors use these primitives instead of their private `Field`, `NumberField` and `OptionGroup` helpers; number options no longer accept a time-like value through a raw number input.

- fe5dedc: Home has two bands. The top band (the verdict, "Needs attention") is always shown; the lower band folds each section to one line while Home is red (any Down or Degraded system, or an active incident), hides the sections the user turned off, and ends with a "Customize home" menu. The shell reads the red state, the saved layout and the previous visit from small reporter hooks, so it imports no domain plugin.

  `@checkstack/frontend-api` adds `HomeAttentionInsertSlot`, `HomeVerdictWarningSlot`, `useHomeAttention` / `useReportHomeAttention` / `useReportHomeAttentionState`, `useHomeLastVisit` / `useReportHomeLastVisit`, `useHomeLayout` / `useReportHomeLayout`, and an environment name directory (`useReportEnvironmentDirectory`, `useEnvironmentDirectory`; the catalog's environment picker reports it). `HomeSectionMetadata` gains `band`, `title` and `hideable`. `@checkstack/ui` adds `CollapsedSectionRow`, the one-line form of a collapsed section. The catalog fills the new `TriageOwnerAssignSlot` with the "Assign" link of an ownerless row.

  BREAKING CHANGES:

  - The context of `HomeSectionSlot` changes from `undefined` to `HomeSectionContext` (`{ collapsed: boolean; expand: () => void }`). A filler that declared no props keeps working; a filler that type-checks its props against the slot must accept the new context. Migration: a lower-band section reads `collapsed` and renders ONE `CollapsedSectionRow` (its `title`, a short summary, `onExpand={expand}`) instead of its body, and still renders nothing when it has nothing to say.
  - Sections are in the top band by default. Declare `band: "lower"` (with a `title`) to be collapsible and hideable. Home's former top cards for announcements and the welcome tour are now lower-band sections; `HomeTopSlot` remains for cards that must sit under the title (the guest sign-in card).

- fe5dedc: Plain-language copy and type names across health checks.

  - Health check types use sentence-case names without "health check": "HTTP or HTTPS", "Script", "TLS certificate", "TCP port", "Game server (RCON)", "DNS", "SSH" and so on, with plain descriptions. The list's "Strategy" column and "All strategies" filter are now "Type" and "All types". The review summary reads "runs a script check every minute" (not "a Script check every 1 minute"); `everyInterval` is exported from `@checkstack/healthcheck-common`.
  - Config fields carry plain titles and descriptions (also served to AI agents as JSON Schema): "Blocked IP ranges", "Proxy URL", "Send a trace header", "Working directory", "Environment variables", "Secret environment variables", "Server name (SNI)", "Reject untrusted certificates" and more. Timeouts are titled by scope: the inherited strategy timeout is "Check timeout", item timeouts "Request timeout", "Script timeout", "Ping timeout", "Greeting timeout". No "collector", "assertable" or "whitelist" in UI copy.
  - Code fields: "Start from a template..." always shows its placeholder, is offered on a script you wrote too, and replacing that script shows an inline Undo (`applyStarterChoice`). The trigger text truncates. A script field's long how-to description folds under a collapsed "How scripts work", rendered as markdown.
  - `ResourcePicker` renders its list in a portal anchored to the search field, so a dialog's scroll area no longer clips it (the quick start's system picker).
  - The result tree leads a labelled field with its label ("Status code (statusCode)").
  - Anomaly per-metric settings name each metric by its label and check item ("Status code (HTTP request)") with the stored path secondary, and the copy no longer says "template" or "assignment".
  - The owning-team picker's no-team choice is "No team (access by role)" and says who can see and edit such an item, instead of "created as a global resource".
  - Settings > Health checks shows the built-in status thresholds (2/5) and run history retention (7/30/365) read-only with where a check sets its own (`builtInHealthCheckDefaults`, `describeRetention`), and says "every check uses these unless it sets its own".
  - Quick start: "Create check" is the one primary entry; Quick start is the quieter shorter path. "Create and start" is always shown, disabled with a hint until a system is picked (`createAndStartBlocker`). The empty state offers the quick start and the full editor.

- fe5dedc: ResultViewer pick mode: clicking a pickable value now opens a small popover anchored to it with the suggested rule sentence and "Add rule"; Shift+click adds the rule directly. In the JSON tree (an ARIA tree with roving focus), Enter on a value opens the popover and Shift+Enter adds directly; focus returns to the tree row when the popover closes.

  - New optional `describePick?: (pick: ResultPick) => string` on `ResultViewer` and `ResultValue` supplies the sentence; without it the popover shows `defaultPickSentence(pick)` ("<label> <operator> <value>").
  - New exports: `PickableValue` (the value button with its popover, for custom viewers) and `defaultPickSentence`.
  - `resolveTreeKey` takes `shiftKey` and returns `activateDirect` for Shift+Enter.

- fe5dedc: Rules read the same everywhere, picks of timings suggest a sensible bound, and new rules no longer show errors right away.

  - `ruleSentence`, `ruleSubject`, `readableJsonPath` and `ruleValueText` in `@checkstack/common` are now the one rule-sentence implementation. `describeRule` (editor, review and AI summaries), the pick popover and the result viewer's rules panel all use it. Numbers are never quoted (`Status code is less than 400`). A JSONPath reads as a field (`Field completed in the response body is false`). A multi-value path always says its quantifier.
  - A picked measurement (a duration, size, percentage or number with a unit) suggests `is less than` a rounded headroom bound (`Execution time is less than 60 ms` for 22 ms) instead of equality with one reading. New helpers: `suggestMeasuredBound`, `niceCeiling` and `isMeasuredField`. `suggestRuleForValue` now takes `{ value, field }`.
  - Run outcomes now record the type of the configured value and the rule's match mode (`valueType`, `match` and `index`, all optional). The result envelope's rule outcomes carry `unit`, `match`, `index` and a typed `value`, so the rules panel shows the rule as it was written.
  - The rules panel shows each outcome in one sentence plus what was seen (`Got 200 (number).`), without repeating the rule or saying "mismatch".
  - Group members read in their group's terms, both in the rules panel and in the editor's live verdicts:
    - In a None of group, a member that holds shows as Matched / Matches (counts against), and one that does not as Did not match / Does not match. Both are neutral.
    - A miss inside a passing Any of group is not flagged.
  - The rule editor keeps a rule or group added after the latest Save or Test attempt neutral until its fields are left or the next attempt. New props: `attemptCount`, and `onShownValidChange`, which drives the issue counts. `onValidChange` still reports every issue.

- fe5dedc: Script health checks: the editor shows a script run the way a real run grades it.

  - The collector script test (`testCollectorScript`) no longer reports a non-zero shell exit as an error. A non-zero exit is a completed run whose `exitCode` the rules grade, exactly like the real shell collector; only a script that cannot start or times out is an error. Regression tests cover exit 3 with the default `exitCode equals 0` rule, a spawn failure and a timeout.
  - `testCollectorScript` accepts the full run context: `system.metadata` and `environment` (`{ id, name, fields }`), so `context.environment` and the `CHECKSTACK_ENV_*` / `CHECKSTACK_SYSTEM_*` variables can be tried in the editor. Additive, optional input fields.
  - The health-check script test panel sends the item's shell `env`, `cwd`, `secretEnv` (placeholders or test overrides, never real secrets) and timeout (capped at 30 s), seeds a placeholder environment, and shows a verdict line (exit code, or the returned `success` and message, or why the run could not complete), a pickable **Result** section with the fields a real run records, the raw returned value, and stdout / stderr as separate sections, with one line explaining what fails a run versus what the rules grade.
  - `ScriptTestPanel` takes `toEnvelope`, `outcomeNote` and `onPick` (pick mode), derives its collapsed badge from the envelope, and has an opaque surface.
  - `healthcheckScriptContext` takes `secretEnv`: mapped secret names are typed on `process.env` and offered after `$`. The result type documents the verdict semantics.
  - Starter templates can be named choices (`StarterTemplateChoice[]` per language): the first seeds an empty field and a **Start from a template** menu offers the rest while the script is empty or an unchanged starter. Health-check scripts ship **Return success**, **Fetch a URL and check JSON** and **Read a value** (TypeScript) and **Check an exit code**, **Fetch a URL** and **Read a value** (shell).
  - The shell collector's `script` description no longer says "exit non-zero to fail the check"; it describes the `exitCode` metric and the default rule.
  - `createCollectorScriptTestRenderer` takes `{ config, onPick? }`.

- fe5dedc: - `useUnsavedChanges` takes `blockNavigation`: while dirty, an in-app navigation to another page is held and the discard prompt shows (`confirmDiscard` continues it, `cancelDiscard` stays). `useUnsavedChangesGuard` turns it on, so its editors now ask before an in-app link leaves them, not only on tab close.
  - `DynamicForm` takes `part: "essential" | "rest"` to render only the required fields without a default, or everything else (flat). `describeFormPart` reports a part's field count and whether a value in it differs from its default.
  - `ResourcePicker` accepts an `aria-label` for its search field.
- fe5dedc: Every Home section now looks like it belongs to the same page. `@checkstack/ui` gains the shared section frame, `SectionCard`, with one header (icon, title, badge, one-line meta and ONE right-aligned action), one list row (`SectionCardRow`), sub-headings, one-line empty and error messages, a skeleton with the exact row height, a footer action row and `SectionCardIconButton` for compact controls. `CollapsedSectionRow` takes the same footprint, and `TerminalFeed` gets a `bare` variant for use inside a frame.

  Verdict bar, Needs attention, For you, Platform problems, Reliability, Coverage gaps, Changed, Get started, the welcome tour, announcements, Your dashboards, System health and Recent activity all render through it, with one vertical rhythm between them and one footer row ("Add another dashboard", "Customize home"). "All clear" is now a calm one-line state of System health instead of a hero card; the Recent activity terminal keeps its monospace log inside the standard frame. Unpin on a pinned dashboard is now a compact icon button labelled "Unpin <dashboard>". `ProblemsList` accepts `embedded` to render as the body of a section.

- fe5dedc: Home's "Needs attention" is one scannable table instead of a card per system. Each row shows the status, the system, up to three issue chips ("+N" for the rest, "+N downstream"), how long the problem has been going on and the owning team or who acknowledged it. Click a row or its chevron to expand it in place into the issue list and the Acknowledge, Snooze and Open incident / Open system actions; with one or two systems the rows start expanded, and on phones the rows become compact cards. A summary strip above the table counts the systems as critical, degraded, watch and healthy; click a count to show only that bucket. Triage contributes the list as a Home section (`HomeSectionSlot`, order 0) and kiosk mode still shows the wall.

  Plugins can extend the table from the frontend through three new slots in `@checkstack/triage-common`: `TriageSummarySlot` (items in the summary strip, context `{ scope, environmentId }`), `TriageGroupActionsSlot` (buttons in an expanded row, context `{ group }`) and `TriageGroupDetailSlot` (content at the bottom of an expanded row, context `{ group }`). The Critical / Degraded / Watch buckets are shared: `TRIAGE_TONE_BUCKETS`, `countTones` and `countGroupsByTone` in `@checkstack/triage-common`, which the dashboard System health widget now reads too. `@checkstack/ui` exports `tableMinWidth` and `FLEX_COLUMN_MIN` for hand-built tables.

  Home preferences keep only the triage scope. A migration drops the `triage_home_preferences.view` column; saved scopes are kept.

  BREAKING CHANGES:

  - `triage.getHomePreferences` and `triage.setHomePreferences` no longer have a `view` field. `setHomePreferences` now takes `{ scope }` (required). Home stacks its sections, so there is no view to save.
  - `HomeViewIdSchema`, `parseHomeView` and `LEGACY_HOME_VIEW_STORAGE_KEY` are removed from `@checkstack/triage-common`. `resolveStoredHomePreferences`, `resolveEffectiveHomePreferences` and `planHomePreferencesImport` no longer take or return a view (`view`, `urlView`, `legacyView`).
  - The triage Home extension id is now `triage.home-section` (was `triage.home-view` on the removed `HomeViewSlot`).

- fe5dedc: The navigation rail's submenus close when you click a link in them. They were pure CSS (hover / focus-within), so the pointer still hovering and the focused link kept them open over the page. The new `HoverFlyout` in `@checkstack/ui` closes the flyout after a link is followed or on Escape, and opens it again on the next hover. The rail's section menus and its Starred / Recent menu both use it.
- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Upgrade lucide-react to 1.91.0 (pinned exactly in `@checkstack/common`).

  BREAKING CHANGES:

  - The `LucideIconName` / `IconName` types follow lucide 1.91. 57 icons were renamed, for example `Trash2` is now `Trash`, `CircleAlert` is now `CircleExclamationPoint`, `TriangleAlert` is now `TriangleExclamationPoint`, `ShieldAlert` is now `ShieldExclamationPoint` and `Link2` is now `LinkHorizontal`. Plugins that name an icon in a route, setting, problem kind or alert type must use the new name.
  - Stored and authored names keep working: `DynamicIcon` maps an old name to its current one through the new `legacyLucideIconNames` / `resolveIconName` exports, so saved alert types, GitOps files and older plugins still show their icon.
  - New plugin scaffolds depend on lucide-react `^1.91.0`.

- fe5dedc: Modal backdrops are a dark veil in both themes: a new `scrim` token replaces `ink` at 40%, which turned near-white in dark mode. When dialogs or sheets stack, only the bottom one tints the page, so the screen no longer darkens with each layer.

  `Input` gains `appearance="bare"` for a borderless field inside its own framed row. The command palette search, the resource and user pickers and the health-check "assign to system" search use it. Zeroing only the ring width by hand left the 2px focus-ring offset painting a frame around the palette's search field.

- fe5dedc: Add `IdText`, the sanctioned way to show a raw identifier (request id, trace id, client id) to the user. It renders a monospace `<code data-id-display>`, which the `checkstack/no-raw-id-display` lint rule reads as intentional and the E2E id-leak guard exempts. `CopyableValue` carries the same `data-id-display` marker. `EditorPage` and `ResultViewer` no longer fall back to an id as a label.
- fe5dedc: Following a link in the notification bell now closes it. On a phone the bell covers the whole screen, so the page changed behind it and you could not tell that you had moved.

  The same fix applies to every dialog, sheet, popover and menu: when the app goes to another page (a link, a button, the browser's Back), an open overlay closes. It also closes when you tap a link to the page you are already on. Filters and tabs inside it, links that open a new tab and external links leave it open. `Dialog`, `Sheet` and `Popover` take `closeOnNavigate={false}` for the rare overlay whose open state is part of the address.

  The developer docs describe the behavior, and the assistant's docs index reflects it.

- fe5dedc: Add `SegmentedControl`: a bordered group of two to four mutually exclusive choices (selected segment filled ink, `aria-pressed` toggles). Used by Home's scope switch and the Triage | Dashboard view switch.
- fe5dedc: Settings shell: every settings page is registered through a settings descriptor.

  - `createFrontendPlugin({ settings: { pages, sections } })` registers settings pages (`sectionLayout: "tabs" | "stack"`) and sections contributed to another plugin's page (with a lazy `load`, rendered by `SettingsContributedSections`, or owning their own route).
  - New hooks `useSettingsPage()` and `useSettingsSectionShown(id)`; new `SettingsPageLayout` and `SettingsSection` in `@checkstack/ui`.
  - The settings shell renders a left navigation with search over pages, sections and fields, grouped into Personal, Organization and Platform.
  - The command palette's settings results link sections as path segments (`/settings/<page>/<section>`).
  - `command-backend` registers the descriptors of host-owned pages without a backend plugin (Developer tools, Plugins).
  - `RESERVED_MOUNTS["/settings"]` drops `infrastructure` and adds `queue`, `logstream`, `metricstream` and `tracestream`.

  Not breaking relative to 0.x: `SettingsPageLayout`, the settings descriptors and `RESERVED_MOUNTS` are new in 1.0; the `/settings` list above is the final state.

- fe5dedc: Add opt-in findability telemetry (Settings > Platform > Findability, `/settings/findability`): aggregate, on-instance counters for search-then-navigate, dead ends (not found, quick back, empty-state exits) and time to reach a page from app start or Home, with an admin report.

  - Off by default. While off, browsers record and send nothing, and the server drops any batch.
  - Only per-day counters per route id are stored; no user id, session, raw URL or raw search text. Normalized search terms are kept only when the admin turns that on. Retention 7-365 days (default 90), swept hourly; "Delete collected data" clears everything.
  - `@checkstack/frontend-api`: new generic findability event bus (`emitFindabilityEvent`, `subscribeFindabilityEvents`, `useFindabilityPageEvent`). `NotFound` and `EmptyState` in `@checkstack/ui` and the command palette emit into it; with no subscriber emitting is a no-op.
  - `@checkstack/navigation-common`: new access rule `navigation.findability.manage` (not granted by default), routes `navigationRoutes`, settings descriptor `findabilitySettingsPage`, and procedures `getFindabilityStatus`, `recordFindability`, `getFindabilitySettings`, `setFindabilitySettings`, `getFindabilityReport`, `clearFindabilityData` (admin ones exposed to AI agents).
  - `@checkstack/common`: `navigation` may mount under `/settings`; new docs slug `findabilityTelemetry`.

  State and scale: counters live in the navigation plugin's `findability_daily` Postgres table (new migration) and are written with one atomic upsert-increment per key, so every pod reads and writes the same rows; settings live in the shared plugin config table. Nothing is duplicated and there is no pod-local state (the client-side buffer is per browser tab only).

- fe5dedc: A page that loads shows the outline of its content instead of a spinner. `PageLayout` takes `loadingKind` ("table", "cards", "detail" or "form"; "table" is the default). When access cannot be checked because the server does not answer, the page says so and offers "Try again now".
- fe5dedc: Add the shell-scroll helper (`getShellScrollElement`, `getShellScrollMetrics`, `getShellStickyTopInset`, `scrollShellTo`, `subscribeShellScroll`, `isShellAtBottom`, `useShellScrollContainer` and the `SHELL_*` constants) as the one place that knows which element scrolls the app shell: the document below `lg`, the shell's `<main>` from `lg` up. `EditorPage`'s section index and active-section tracking, the result viewer's sticky verdict header (pins below the sticky top bar), `PageLayout fillHeight` (marks `data-fill-height` so the shell can size it on a phone) and `TableScroller`'s dev check now go through it. `Sheet` and `Dialog` reset `--shell-top-offset` because they are their own scrollport.
- fe5dedc: A job or cache list that shrinks while you are on a later page takes you back to a page with entries, instead of saying the list is empty.
- fe5dedc: An installed plugin runs on the platform's own copy of the `@checkstack/*` packages, `zod`, `drizzle-orm` and `@orpc/*`.

  Security: before, an installed plugin could bring its own copy, and the platform then did not know which of its settings are secret. Such values were stored in plain text and returned to the browser. Values that were stored that way are encrypted automatically once the platform and the plugin have started. A package that would load another copy is refused.

  State that has to be one per process (registries, React contexts, brands) is now shared between copies in the backend and in the browser, and every error about a plugin carries a stable code such as `[CSP410]`, explained on the "Boot rules and errors" page.

  BREAKING CHANGES:

  - Ids are checked where they are written. `definePluginMetadata`, `defineHook`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `createApiRef`, `defineFieldKind`, `defineOptionsResolver` and `defineConfigRegistry` throw on an id that is not `<pluginId>.<name>`.
  - `defineFieldKind` throws when the id exists with another value schema.
  - The result viewer kinds are renamed: `tlsCertificateChain`, `dnsRecords` and `sqlResultGrid` to `healthcheck.<same name>`, `browserSteps` to `healthcheck-browser.steps`, `httpSteps` to `healthcheck-http.steps`.
  - A hook payload schema that transforms to another type no longer compiles, and emitting a payload the schema rejects is an error in development.
  - `DEFINED_ACTION`, `DEFINED_TRIGGER`, `DEFINED_OUTCOME` and `DEFINED_ENTITY_TRIGGER` are strings, so the compiler says `use defineAction()` for a plain object.
  - Display-name namespaces of an installed plugin start with its plugin id.

- fe5dedc: Plugin UX hooks. `useMutation` / `useGatedMutation` take `toast: { ok?, fail }` and every in-repo mutation toast uses it. `@checkstack/ui` adds `useConfirm` with `ConfirmProvider` (mounted once by the host), `useEditorForm` and `QueryBoundary`; confirmation dialogs, editor pages and list ladders across the frontends are migrated to them, and redundant same-plugin `refetch()` calls after mutations are removed. `@checkstack/catalog-common` adds `defineSystemTab` and `defineSystemTabSection`, and every system hub declares its tab from one typed query procedure with the read access derived from the contract (the dependencies tab is now gated by its query's read rule). `@checkstack/frontend-api` exports `createRegisteredContext`, the mutation feedback context and the typed query procedure helpers. `@checkstack/ui` also adds `withToast`, `useUnsavedChangesGuard` and the `QueryBoundary` `queries` / `idle` / `isMissing` props; `toast.fail` is optional. Nothing public was removed or changed incompatibly (additive only), so the bumps are minor. `DashboardView` (not exported from the package) loses its unused `deleting` prop.
- fe5dedc: Porcelain app shell: the classic header and sidebar are replaced in place.

  BREAKING CHANGES:

  - `NavbarLeftSlot`, `NavbarCenterSlot` and `NavbarRightSlot` are removed from `@checkstack/frontend-api`. Mount headless components (synchronizers, guards, registrars) on the new `ShellHeadlessSlot`, the search trigger on `TopBarSearchSlot` and top bar controls on `TopBarActionsSlot` (`metadata: { position: "notifications" | "account", priority? }`).

  Other changes:

  - The account menu no longer holds the theme, reduce motion and density toggles; they moved to the new Settings > Personal > Appearance page (`/settings/appearance`, `themeRoutes` in `theme-common`). Signed-out visitors keep the theme / reduce motion toggles in the top bar. Account menu priorities are now Profile 10, Notification preferences 20, Appearance 30, Help 40 (now with the Documentation link), About 50, Sign out 100; "Logout" is renamed "Sign out".
  - Incident and maintenance detail links carry the originating system as `?fromSystem=<id>` instead of `?from=<id>` (`from` belongs to the global time range). Old `?from=<id>` links are still read (`readFromSystemParam` / `FROM_SYSTEM_PARAM` in `catalog-common`).

  New:

  - Shell slots in `frontend-api`: `ShellHeadlessSlot`, `TopBarSearchSlot`, `TopBarScopeSlot`, `TopBarActionsSlot`, `ShellRightPanelSlot`, `SidebarTopBandSlot`, `IaBadgeSlot`, `NavItemDecoratorSlot`, `BreadcrumbActionsSlot`, `IaLandingStatSlot`.
  - Route options `scope` (`{ environment?, time? }`), `kiosk` and `recent` (starrable / recorded in Recent).
  - `useGlobalScope()` / `useGlobalScopeDefaults()` / `useReportDefaultEnvironment()`: environment and time range in the URL (`env`, `from`, `to`, `refresh`), sticky across navigation, with pause (signal-driven invalidations are buffered while paused). The time-range grammar (`TimeRangeSchema`, `resolveTimeRange`, presets, refresh intervals) moved to `@checkstack/common`; `dashboards-common` re-exports it.
  - `usePageContext()`, `useBreadcrumbLabel()`, `useDeclarePageSubjects()`, `useCrossAreaLink()` and `readNavigationOrigin()` for IA breadcrumbs and "Back to" links; `useKioskMode()` / `KIOSK_PARAM` for wall mode.
  - Shell: Starred / Recent band, six IA level-1 entries with an 88px labelled rail (icon above label, flyouts, `[` to toggle), top bar with search, freshness marker, environment picker (contributed by catalog), time range, Assistant panel toggle (`mod+J`), notifications and account menu; IA breadcrumbs; `/monitors`, `/explore` and `/settings` landing pages; `?kiosk` wall mode on Home and dashboards (forced dark theme via the new `ThemeProvider forcedTheme` prop, not persisted; clock; Esc exits; idle cursor hides).
  - `signal-frontend`: `useSignalActivity()` (throttled time of the newest signal).
  - `command-frontend`: the palette indexes every page the user can open (listed IA pages, param-less child pages, sections as `?tab=`) with their keywords; the exported `GlobalShortcuts` now navigates in-app instead of reloading.
  - `ai-frontend`: an Assistant right-hand panel (placeholder that opens the full assistant).
  - Catalog system, incident, maintenance and dashboard pages set their breadcrumb label and opt in to Starred / Recent.

- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Light-mode status contrast: `border-strong` now reaches 3:1 on every surface (light #87887F, dark #6A7077) and status words use the `-text` tokens (`text-status-down-text`). A new `themes.contrast.test.ts` parses `themes.css` and fails when a status text token is below 4.5:1 or `border-strong` below 3:1 on any surface.

  Upgrade notes (not a breaking change to any package API):

  - `border-strong` is darker in both themes (secondary borders), which breaks pixel-exact visual comparisons.

- fe5dedc: Server-stored interface preferences: layout density and "Reduce motion".

  - `theme-common`: new `getUiPreferences` / `setUiPreferences` procedures (user-scoped like `getTheme` / `setTheme`, both exposed to the AI assistant and MCP as read / write tools). The preferences are `{ density: "comfortable" | "compact", reduceMotion: boolean }`; `setUiPreferences` takes a partial update and returns the resolved values, and `getUiPreferences` also reports `saved` (false = defaults). New exports: `UiPreferencesSchema`, `UiPreferencesUpdateSchema`, `UiDensitySchema`, `DEFAULT_UI_PREFERENCES`, `resolveStoredUiPreferences`.
  - `theme-backend`: the `user_theme_preference` table gains nullable `density` and `reduce_motion` columns (migration `0001`). NULL means "never saved" and resolves to the default. Rows are removed with the user as before.
  - `theme-frontend`: new `useUiPreferences()` hook (apply locally at once, save to the server for signed-in users, revert on a failed save) and a headless `UiPreferencesSynchronizer` that applies the server values once per sign-in. On the first load it imports this browser's existing localStorage density / low-power values once, then the server is the source of truth and localStorage is only a first-paint cache. The user-menu and navbar toggles now use the hook; the "Low Power Mode" toggle is renamed **Reduce motion**.
  - `ui`: `PerformanceProvider` gains `reduceMotion`, `prefersReducedMotion` and `setReduceMotion`, reads its cache synchronously (no first-paint flash) and exports `REDUCE_MOTION_STORAGE_KEY`, `parseStoredReduceMotion` and `resolveIsLowPower`. `isLowPower` keeps its name and is true when Reduce motion is on OR `prefers-reduced-motion: reduce` matches. `DensityProvider` exports `DENSITY_STORAGE_KEY`, `densitySchema` and `resolveDensity`.

  Upgrade notes (not a breaking change to any package API):

  - The automatic FPS probe in `PerformanceProvider` is removed. Devices are no longer switched to low-power mode automatically (and the "Low power mode was automatically activated" toast is gone); motion is reduced only when the user turns on Reduce motion or the OS asks for it. Existing localStorage values (including ones the probe wrote) are kept and imported once for signed-in users.
  - `PerformanceProvider` no longer uses `useToast`, so it no longer needs to sit inside a `ToastProvider`.
  - `manualLowPower`, `toggleManualLowPower` and the new `setManualLowPower` on `usePerformance()` are deprecated aliases of `reduceMotion` / `setReduceMotion`. They change only the local value; use `useUiPreferences()` from `@checkstack/theme-frontend` to save the preference for a signed-in user.
  - For signed-in users, density and Reduce motion now come from the server and override the browser's cached value after load.

  State and scale:

  1. Where does the state live? In Postgres, `user_theme_preference.density` / `reduce_motion`, one row per user (the same row as the theme). localStorage holds only a first-paint cache plus a one-time import flag.
  2. Does a read return the same answer on every pod? Yes: `getUiPreferences` reads the shared table directly, with no pod-local cache.
  3. Is it duplicated? The localStorage copy is a cache that the server value overwrites on every sign-in; the only write path to the source of truth is `setUiPreferences`.

- fe5dedc: Not breaking relative to 0.x: `StatusIconChip` and the `formatAgo` alias were interim additions of this release and are removed again before 1.0 (use `StatusBadge`, `StatusGlyph` or `CountPill`, and `formatCompactAgo`). `SystemRail` and `WallView` now call `formatCompactAgo` directly.

  `AccessDenied` drops its tinted destructive card for the flat Porcelain card (4.5:1 text contrast). The Storybook a11y runner waits for animations to finish before measuring and the axe baseline shrank from 57 to 54 stories (colour-contrast entries 20 to 2).

- fe5dedc: Problem story foundation: the problem page now leads with what is wrong in plain language and never shows a raw id.

  - `@checkstack/common`: `StoredText` (`StoredTextSchema`, `toStoredText({ ref, params })`, `resolveStoredText`) for text that is persisted as JSON and still translatable.
  - `@checkstack/frontend-api`: `useText()` resolves `StoredText`; the `DisplayNameRegistry` (`registerDisplayNameNamespace`, `FrontendPlugin.displayNames`, `useDefinitionNameLookup`) lets the owning plugin name its ids with a batched, deduplicated lookup; `usePluginClientFactory`.
  - `@checkstack/ui`: `DefinitionName`, `useDefinitionName(s)` (stored label, then registry, then "Unknown {noun}", skeleton while loading, raw id only as a tooltip).
  - `@checkstack/problems-common`: `ProblemStorySchema` (findings, groups, items, facts, links), `diffStories`, `defineStoryLinkResolver` and `resolveStoryLinks`; `ProblemDetail` gains `story`, `storyAtOpen` and `hasStory`, `ProblemSummary` gains `trend`.
  - `@checkstack/problems-backend-api` / `@checkstack/problems-backend`: `report()` accepts an optional `story`; stored in three new nullable columns (new migration), recomputed on every report and at close, with `trend`. Old rows read back a default story built from title and summary. An unknown kind shows "Unknown problem type" instead of its id.
  - `@checkstack/problems-frontend`: the problem page is rebuilt: headline and trend, action bar, grouped findings with then-to-now deltas, "Where to look" links resolved through their owners, timeline and technical details folded away; kinds without a story keep their evidence renderer in the findings position.
  - `@checkstack/healthcheck-backend`: test fixtures follow the new snapshot shape.

  BREAKING CHANGES:

  - `ProblemSnapshot` and `ProblemDetail` carry a required `story`; `DisplayNameNamespace.noun` is required.
  - `useText()` now accepts `Text | StoredText`.

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

  Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

  `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.

- fe5dedc: Last pre-1.0 QA pass of the interface. The problems list gets system and kind filters kept in the URL and a total count. The Home reliability list says how fast the error budget burns in words ("2.7x too fast"). The system Checks tab groups the environment rows under each check and labels the last run. The status page builder no longer repeats a block's title and truncates it on phones. An empty error-budget bar reads as used up. The Add system link has a plus icon, the Embeds nav item has its own icon, and empty-state descriptions no longer contain spaced hyphens. The group editor uses the same "Who can change this" control when adding and editing. A denied system or environment page tells you who can grant access.
- fe5dedc: Pre-1.0 visual QA fixes to the shared UI kit and shell.

  Forms: the show/hide eye of a secret field is centered in the input (and uses the 16px icon like other in-input adornments); a stored secret's placeholder is just dots, the single helper line explains it; array rows are named by the singular noun ("Namespace 1", "Add namespace" instead of "Namespaces #1" / "Add item") with their Remove button inside the card; switch rows align label, description and toggle with the other fields; the required star sits next to the label everywhere; selects say "Select authentication protocol" instead of title-casing mid-sentence; "(stored in seconds)" is dropped from field descriptions; number hints never print the implicit 9,007,199,254,740,991 bound; acronyms in key-derived labels are cased right ("Local SIP port").

  Editor pages: a pristine form no longer shows red "N to fix" badges (section headers and the index wait for the first edit or save attempt); the save bar is exactly as wide as the cards, puts the summary on its own row on a phone and the section header keeps its actions on the title row (icon-only on a phone, "Collapse" / "Expand").

  Components: `SegmentedControl` keeps its natural width in a grid or column parent; `DialogHeader` is left-aligned on a phone and `DialogFooter` buttons have a gap; `ConfirmationModal` shows a check icon (not a warning triangle) for the `info` variant; `DurationInput` presets are 32px chips with full unit words and the echo is hidden when it only repeats the boxes; `Button` neutralizes a caller's `mr-2` icon margin so icon gaps are not doubled; `CountPill` shows one number when everything counted is a problem ("8", not "8/8"), explains itself on hover and accepts `problemNoun` / `totalNoun`; `TimeSeriesChart` reference lines and labels use `hsl(var(--x))` (they were invalid colors, so the SLO target line was invisible); `StatusUpdateTimeline` stacks the badge above the message on a phone and uses the shared date formatter; `DateTimePicker` orders its date fields by the viewer's locale; `LinksEditor` is titled "Links" and opens its add form on demand; `ResourcePicker` says "a user" / "an SLO" correctly; `NotFound` says "Page not found" and takes a `subject` ("System not found"); `.numeric` no longer turns zeros into slashed zeros in prose, and 12-hour times lose their leading zero.

  `EmptyState` is the one empty-state pattern: it always shows an icon, takes a `reason` (why it is empty) next to `description` (what it is) and one primary action, and has an `embedded` mode for use inside an existing card.

  Browser tab: pages built on `PageLayout` now name the tab ("Secrets · Checkstack") through the new `usePageTitle`, the base title is "Checkstack" (was "Checkstack Health Monitor"), and the live status prefix reads "Systems down · " instead of "(down) ".

  Follow button: the instance-wide follow reads "Following everything" instead of "Following via Everything", and the header button uses the default 32px height and an outlined (not filled) not-yet-followed state so the page's create action stays the one primary button.

  Follow-ups: `TimeSeriesChart` takes `maxValue` (100 for percentages) so an availability axis ends at 100% instead of 120%; the `DateTimePicker` clock follows the locale (12-hour with an AM/PM toggle in en-US) and its box, like `TimeOfDayInput`, uses the standard input surface; `Tabs` re-reveals the active tab once the overflow chevrons appear, with padding; the code editor's Expand button sits on its own row above the editor, and Monaco's overview-ruler bar and the touch keyboard glyph are gone; new `DialogCancel` (the one bordered Cancel), `RowActionMenu` ("..." menu; `RowAction` is a 40px target on a phone), `SchemaForm` `card` prop, `x-suggest` / key-inferred suggestions for time-zone and language fields; the run result header uses the shared status glyph + word and moves "Copy JSON" into a "..." menu; text-valued `KpiValue` / `StatTile` use the sans face; `MarkdownBlock` wraps long words and inline code.

- fe5dedc: Freeze the queue and cache backend contracts for 1.0. `api-snapshots/queue.v1.json` and `api-snapshots/cache.v1.json` were regenerated with `--accept-breaking` (the queue and cache RPC shapes below changed inside the unreleased v1).

  New: backends declare what they are. `QueuePlugin.capabilities` (`distributed`, `persistent`, `recurring`, `delay`, `priority`) and `CachePlugin.capabilities` (`distributed`, `persistent`, `stats`, `listEntries`) are required, and the in-process backend declares `isDefault`. The platform never branches on a backend id any more: the settings pages warn for any backend whose `capabilities.distributed` is `false`, the managers start a fresh install on the backend that declares `isDefault` (at most one, and its config must parse `{}`; a second one throws naming both plugins), and the cache runtime panel offers stats and entries from the declared `stats` / `listEntries`. The ids `memory`, `bullmq` and `redis` are persisted data and stay as they are, so stored configuration keeps working.

  New: declared lifecycle and connection tests. `CacheProvider.close?()` replaces the `"stop" in provider` duck typing; `CacheProvider.testConnection?()` and `Queue.testConnection()` answer with a `ConnectionTestOutcome`. New `queue.testConnection` and `cache.testConnection` RPCs and a Test panel on both settings tabs check a draft before it is saved; `setActiveBackend` refuses to switch when the check fails. When the plugin that contributed the ACTIVE backend is uninstalled, the managers close and drop what they built from it, log an error and report `unavailable` (`getActiveState()`, `status` / `unavailableReason` on `getConfiguration`) instead of serving a dead backend; reinstalling the plugin rebuilds it from the stored configuration. A contributor that forgets `contributes: [queueBackendExtensionPoint]` / `[cacheBackendExtensionPoint]` now fails its boot with a clear message (`scripts/extension-point-ordering.test.ts` checks it statically).

  BREAKING CHANGES:

  - `QueuePlugin.createQueue({ name, config, logger })` (was `createQueue(name, config, logger)`) and `CachePlugin.createProvider({ config, logger })` (was `createProvider(config, logger)`). `CreateQueueArgs` and `CreateProviderArgs` are exported.
  - `QueuePlugin` and `CachePlugin` require `capabilities`; `label` and `description` are `Text`, `icon` is optional.
  - `Queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `getRecurringJobDetails({ jobId })` take one object. `EnqueueOptions` and `ScheduleRecurringOptions` are exported. `Queue.testConnection()` returns `Promise<ConnectionTestOutcome>` (was `Promise<void>` that threw).
  - `CacheProvider.get({ key })`, `set({ key, value, ttlMs })`, `delete({ key })`, `deleteByPrefix({ prefix })`, `has({ key })`. `getStats` and `listEntries` are implemented if and only if the plugin declares `capabilities.stats` / `capabilities.listEntries`. `stop()` is replaced by `close()`.
  - `CachedScope` (`@checkstack/cache-utils`): `wrap({ key, loader, ttlMs })`, `wrapMany({ ids, keyFor, loader, ttlMs })`, `wrapManyBatched({ ids, keyFor, load, ttlMs })`, `invalidate({ key })`, `invalidatePrefix({ prefix })` and `onError({ op, error })`.
  - `QueueManager.setActiveBackend({ pluginId, config })` and `CacheManager.setActiveBackend({ pluginId, config })`; both managers gain `testBackend({ pluginId, config })` and `getActiveState()`.
  - `UnrecoverableJobError({ message, cause })` takes one object.
  - `queue.getPlugins` and `cache.getPlugins` answer the shared registry metadata (`label`, `description`, `icon`, ...) plus `capabilities` and `isDefault`: `displayName` is now `label`. `getConfiguration` and `updateConfiguration` add `status` (`active` or `unavailable`) and `unavailableReason`. `PluginConfigForm` in `@checkstack/ui` takes `label` instead of `displayName`.
  - `createMockQueueManager` (`@checkstack/test-utils-backend`) follows the new `Queue` and `QueueManager` shapes.

- fe5dedc: Add `ResultValue`, the value tree without a verdict, for payloads and data that are not test results. Custom result views now receive the standard sections as `standard`. `ScriptTestPanel` renders its result in `ResultViewer`: return value, stdout and stderr appear as sections, with a verdict and a run-again action.
- fe5dedc: A failed health-check run now explains itself.

  - Each check item has its own name. `CollectorStrategy.describeInstance` names one instance from its config and result (`GET https://api/health`, `“Player <*> joined the game” pattern`, `A example.com`, a script's first comment), implemented by every multi-instance collector. Items that would still read alike are numbered. Tabs, rule groups, the headline and the AI run tools use these names.
  - Rules are said in field labels, attributed to their item: `“Player <*> was kicked from the game” pattern: occurrences 1, expected less than 1`. New `explainRun` (healthcheck-common) builds the headline, item names and rule texts; `getRunById` and `getDetailedHistory` return it as the optional `explanation` field, and the run list rows and the rule filter use it.
  - The run detail groups rules under their check item when a check has several; a click on the item or a rule selects that item's tab. The headline wraps instead of being cut off.
  - The pattern-occurrence collector records the evidence: `pattern`, `lastMatchedLine` (credentials redacted, at most 500 characters) and `lastMatchedAt`. The pattern-metric collector records `pattern`. Older runs still parse and render.
  - Run-list rows no longer show a bare "None" for a run without an environment.
  - The result viewer's filter box appears only for a large or nested result.
  - New helpers: `ruleFailureClause` and `expectedPhrase` (common), `quoteInstanceValue`, `firstScriptLine` and `urlForInstanceName` (backend-api).

- fe5dedc: A save pressed while a form of the page is still loading waits for it. A quick click on "Create health check" could miss the empty URL, because the form of the check item was not there yet. Editor pages say so with the new `settling` prop of `EditorSaveBar` and `useSaveShortcut`.
- fe5dedc: A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

  - A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
  - New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
  - `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
  - `validateDefinition` takes an optional `automationId`, the automation being edited.

- fe5dedc: A page shows at most two navigation columns and one tab row.

  - `@checkstack/ui`: `EditorBody` hides the section index when an editor has fewer than three sections (`shouldShowSectionIndex`, `MIN_SECTIONS_FOR_INDEX`); editors with three or more sections look exactly as before. `SettingsPageLayout` no longer renders the page's section tabs on a sub-route of the page (the role editor under Teams and access). `EditorSectionIndex` carries `data-nav-column`.
  - Queue, Cache and Developer tools replace the second tab row inside their page tabs with a segmented control (job state, entry sort, API view, snippet language).
  - Every `<aside>` and `<nav>` now says what it is with `data-nav-column` or `data-nav-ok`, enforced by `scripts/nav-columns-tagged.test.ts`.

- fe5dedc: The remaining fixed-id settings pairs move to `defineSettings`: notification retention, platform registration, MCP OAuth, the health-check notification defaults, the global sandbox default, the secrets backend and Vault configs, and the active queue and cache pointers. Persisted config ids, versions and encrypted secrets are unchanged, so every stored row keeps loading (`scripts/settings-stored-rows.test.ts` loads an old-shape row for each set). Raw `ConfigService` stays only for rows addressed by a dynamic id (per strategy, user or connection).

  - `SettingsService.find(def)` and `findRedacted(def)` return `undefined` for a row that was never saved (`get` still returns the default).
  - `defineSettings` takes `readScope: "type"` for a read that team-scoped users may use while only a global rule writes; generated redacted outputs keep their defaults.
  - `toJsonSchema` and `toInputJsonSchema` live in `@checkstack/common` (still re-exported by `@checkstack/backend-api`).
  - New `SettingsForm` in `@checkstack/ui` renders a plain settings section from the definition (the notification retention and the sign-in registration sections use it).

  BREAKING CHANGES:

  - `auth.getRegistrationSchema` and `notification.getRetentionSchema` are removed; render the form from the settings schema (`SettingsForm`).
  - `auth.setRegistrationStatus`, `auth.setMcpOAuthSettings`, `notification.setRetentionSettings` and `healthcheck.setPlatformNotificationDefaults` return the saved settings instead of `{ success }` or nothing.
  - `readGlobalSandboxDefault`, `writeGlobalSandboxDefault` and `createSandboxPolicyService` take `settings` instead of `configService`; `globalSandboxDefaultConfig`, `backendConfigVersioned` and `vaultConfigVersioned` are replaced by `globalSandboxDefaultSettings`, `backendConfigSettings` and `vaultConfigSettings`; `createBackendConfigStore` and `createVaultConfigStore` take `settings`.
  - `HealthCheckService` takes a `SettingsService` as its fourth constructor argument (was `ConfigService`), and the health-check router option `configService` is now `settings`.

- fe5dedc: Settings show only what you can change. Organization and Platform settings pages (Teams and access, Secrets, Integrations, GitOps, Telemetry and its stream sections, Queue and cache, Plugins, Satellites, Script packages) now appear in the settings menu, settings search, the command palette, `command.findSettings`, the sidebar and the route guard only for a person who can change something on them: the manage-level rule (or `operate` for a GitOps sync) or a team capability (owner, editor or creator grant, team manager). Read-only callers such as a Viewer no longer see them, and every signed-in user no longer sees Secrets. Opening such a URL shows the standard "Access denied" state with one line saying who can change it, derived from the gate. Read rules and read procedures are unchanged, so secret pickers, integration pickers and sync status keep working.

  - `@checkstack/common`: new `managesAnyTeam` gate clause and principal fact, and `auditSettingsChangeGates` (run by `bun run check:manage-capabilities`) that fails on a read-level, member-level or open gate on an Organization or Platform section.
  - `@checkstack/auth-common`: `getMyAccessRules` also returns `managesAnyTeam`, `getMyTeams` also returns `managedTeams`, and a new service-only `isTeamManager` procedure lets the command palette and agents use the same team-manager gate. Teams and access is gated on managing a team instead of membership. Profile gains a read-only "Your teams" section listing the person's teams and role in each.
  - `@checkstack/command-backend`: the settings principal includes `managesAnyTeam` so `findSettings` and palette settings results match the UI.
  - `@checkstack/frontend-api`: `NavVisibilityContext` and `isNavEntryVisible` carry `managesAnyTeam`.
  - Welcome tour: telemetry and GitOps steps that opened a settings page are now offered at the level that can change it.
  - `@checkstack/common`: `describeWhoCanChange` and `describeWhoCanChangeRoute` derive that line from a settings gate or a route guard (global rule, team capability or procedure gate).
  - `@checkstack/ui`: `AccessDenied` takes an optional `hint` line; new stories for `SchemaTree`, `TimeZoneBoundary`, `CaptionWithDelimiters` and the hinted denied state.

- fe5dedc: The JSON Schema tree builder (`buildSchemaTree`, `schemaToExample`, `parseJsonSchema`, ...) moves from `@checkstack/api-docs-common` to `@checkstack/common`, and the schema viewer (`SchemaViewer`, `SchemaTree`) moves to `@checkstack/ui`, so the API reference and the GitOps Kind registry share one viewer. Schema nodes can carry an `x-added-by` badge.
- fe5dedc: Sign-in methods get a setup page each. Settings > Sign-in > Sign-in strategies is now a list of compact rows (icon, name, Enabled / Disabled / Not configured badge, how many accounts signed in with it, and a Set up or Edit link) instead of expandable cards with long inline forms. Each method opens `/settings/sign-in/strategy/<id>`, built on the shared connector setup kit: a collapsible "Before you start" section with the method's setup steps and the URLs to register at the identity provider (GitHub callback URL, SAML ACS and metadata URLs) with copy buttons, the method's settings in sections, a Test section and a Status switch that explains a disabled method cannot be used to sign in. Saving still refuses a change that would leave no administrator with a working sign-in method, and says so in full next to the Status switch.

  - `@checkstack/auth-common`: new `auth.testStrategy({ id, config? })` procedure returning `{ ok, message, details?, durationMs? }`. It tests a DRAFT configuration without saving it (a blank secret uses the stored one) and has the same authorization as `auth.updateStrategy` (`auth.strategies` manage, global). `auth.getStrategies` now also returns `userCount` (one grouped query), `setupUrls` and `testable` per strategy. New settings sub-route `strategyEdit`.
  - `@checkstack/backend-api`: `AuthStrategy` gains optional `test({ config })` (check a draft against the real system; resolve `ok: false` for a transport or handshake failure) and `setupUrls({ baseUrl })` (the URLs to register at the identity provider), plus the `AuthStrategyTestResult` and `AuthStrategySetupUrl` types.
  - `@checkstack/auth-ldap-backend`: the test connects, binds with the service account and runs the user search once, reporting how many entries matched (never their data). Entry point: `testLdapConfig`.
  - `@checkstack/auth-saml-backend`: the test fetches the IdP metadata URL fresh (or parses the pasted metadata, or checks the manual URL and certificate) and reports the entity ID and signing certificate expiry; an expired certificate fails. The ACS URL now comes from one shared helper used by the sign-in and the setup page. Entry point: `testSamlConfig`.
  - `@checkstack/auth-github-backend`: the test checks the client ID and secret format only and says so (GitHub cannot verify them without a sign-in). Entry point: `testGithubConfig`.
  - `@checkstack/ui`: `useConnectorSetup` / `ConnectorSetupLayout` accept `leadSections` and a `lead` slot for sections that come before the schema's (such as "Before you start").
  - `@checkstack/auth-frontend`: the old expandable `AuthStrategyCard` is removed. It was an internal component, not part of the package's public API.

- fe5dedc: Shared UI kit gaps closed and their workarounds removed. `@checkstack/ui`: `SegmentedControl` (plain single choice) is a real radio group (`role="radiogroup"`/`radio`, one tab stop, arrow keys) with a per-option `ariaLabel`; `ListboxOption` is keyboard reachable and operable (click, Enter, Space), takes `trailing`, `onHover`, `multiline` and `managedFocus`; `FormError` gets `live={false}` for error values in table cells; `OptionCardGroup` gets an `action` mode, `descriptionAs` and keeps a group whose value matches none of its cards tabbable; `Chip` gets `tone`, a non-toggle `onClick` (popover trigger) and forwards its ref and props; `Subheading` takes `id` and `tabIndex`; `Panel` can render as `article`; `RadioGroupItem` takes `id`; `Disclosure` takes `disabled`; `DropdownMenuItem` takes `ariaLabel`; `Button variant="link" size="inline"` is inline-flex when it holds an icon; new `RowButton` for list rows that are one button. Call sites in the command palette, automation, secrets, health checks, catalog, dashboards, logs, voice, tips, triage, the maintenance and announcement editors now use them. Maintenance window labels and the announcement schedule summary render in the display time zone, and the UI-kit guard now also scans plain `.ts` logic modules for date-fns formatting and hard-coded locales.
- fe5dedc: System hub Overview matches the Porcelain mockup. The outage banner is a box with a 3px status-coloured top rule and a two-column fact grid (Down for, Failing, Response with an incident link, Reach). The Overview "Health checks - last 24 hours" card shows one row per check with a 96-tick heartbeat strip (tall coloured ticks for degraded and down, hatched for maintenance), the uptime and a shared time axis, fed by the new bulk `healthcheck.getSystemCheckHeartbeats` read (no per-row requests). SLOs are cards side by side with the large availability number, the error-budget `SloScale` ruler and a note ("31% of budget left, burning 2.4x too fast, empty in ~4 days"). The rail rows (Depends on, Affected downstream, Recent changes) carry a status glyph and a right-aligned mono meta through the new `StatusRow` and `statusMetaText` in `@checkstack/ui`; recent changes are single truncated lines.

  The per-environment words in the header meta line now agree with the system status: a system-wide cause (forcing incident, breaching SLO, maintenance, triage) that no environment explains is folded into every environment (`foldSystemWideStatus`), so a Down header no longer sits next to "production up".

  Not breaking relative to 0.x (new in 1.0): `buildOutageBanner` in catalog-frontend returns `{ status, facts }` instead of the `headline` / `failing` / `response` / `reach` strings.

- fe5dedc: Wide tables are easier to scroll sideways. Every table scrolls inside the new `TableScroller`: its horizontal scrollbar sticks to the bottom of the screen while the table continues below, the scroll area can be focused and scrolled with the arrow keys, and an edge line shows that more columns are hidden. `Table` takes an optional `scrollLabel` that names the scroll region.
- fe5dedc: Add `TightText` to `@checkstack/ui`: renders a short value ("9 s", "04:21 PM") with a narrow gap also in a monospace face, where a thin space alone still rendered as a wide gap. The system page's "Down for" value and the wall clock use it. The Home tasks strip no longer shows a grey block in an unfilled last-row slot. The docs index reflects the new theming note.
- fe5dedc: Accessibility: clear the Storybook axe baseline (54 entries to 0).

  - `Toggle` accepts `id`, so a `<Label htmlFor>` names it; `DynamicForm` boolean fields pass it.
  - `DurationInput` gets `unitAriaLabel` (default "Duration unit"); the `Pagination` page-size select is named "Rows per page"; the `DateTimePicker` calendar button, `StrategyConfigCard` expander, `KeyValueEditor` / `SecretEnvEditor` remove buttons and the secret visibility toggle now have accessible names (the toggle also a 24px target).
  - `Slider` forwards `aria-label` / `aria-labelledby` to its thumb.
  - `Tabs` only sets `aria-controls` when the active tab's `TabPanel` is mounted.
  - `TraceWaterfall` rows are no longer a button wrapping a button: the span name is the keyboard-focusable select control and the expand chevron is a 24px target.
  - `ColorPicker` no longer nests the native color input in its swatch button; `Markdown` renders images with an empty `alt` when none is given; `CopyableValue` multiline blocks are keyboard-scrollable; `DropdownMenuSeparator` has `role="separator"`; the `fx` toggles carry "fx" in their accessible name.
  - `CodeEditor` switches to accessible `checkstack-light` / `checkstack-dark` Monaco themes (replacing the pure-red `attribute.name` token) once the editor services are ready.

  No breaking changes for consumers. A `Select` trigger without a visible label still needs its own `aria-label`, because combobox roles are not named from their content.

- fe5dedc: Add the connector setup kit to `@checkstack/ui`, so notification channels, sign-in methods, secrets backends and team channels can share one setup page on the editor kit: `splitSchemaSections` / `mergeSectionValue` (a config schema cut into its `x-sections`, generalised from the GitOps provider editor), `SchemaFormSections` / `useSchemaFormSections` (one editor section with a form per schema section, issues mapped to their section), `ConnectorTypePicker` (a keyboard-accessible radiogroup of type cards, or a fixed read-only row), `ConnectionTestPanel` (the Test step with a result that clears on edits), and `ConnectorSetupLayout` / `useConnectorSetup` (Type, schema sections, Test and Status in the standard order).

  `@checkstack/gitops-frontend` now uses the shared helpers and drops its private copies.

- fe5dedc: Add the `EditorPage` kit to `@checkstack/ui`: `EditorSection`, `EditorSectionIndex`, `EditorBody`, `EditorSaveBar`, `useEditorSections`, `useSaveShortcut` and their pure rules (`editorSaveState`, `issueCountsBySection`, `editorSectionAnchor`). Rich create and edit forms use it to become full-page editors with sections, a section index and one sticky Save, like the health-check editor. The docs index now includes the new "Editor pages" developer guide.

  `EditorBody` draws the section index itself and its `index` prop (the `indexProps` of `useEditorSections`) is required, so every full-page editor shows the same section sidebar.

- fe5dedc: Make form alignment structural. Every single-line control (`Input`, the `Select` trigger, `NumberInput`, `DurationInput`, `TemplateValueInput`, `ResourcePicker`, `TimeOfDayInput`, `DateTimePicker`, `ColorPicker`) now shares one height (`controlHeight`), with `controlSize="sm"` as the dense variant on `Input`, `SelectTrigger` and `NumberInput`. New `FormGrid` lays `FormRow`s out on shared subgrid tracks (label line, hint, control, help or error), `FormRow` gains `icon`, `help`, `labelId` and `errorId` and a fixed-height label line, and `FormGridAction` puts a button on the control line. New `SuggestInput` is a free-text field with suggestions, the replacement for a native `<datalist>`.

  Controls no longer take a height override: remove `h-*` classes from `Input` / `SelectTrigger` and pass `controlSize="sm"` for the dense height. `ColorPicker` is now the shared control height (it was 40px).

- fe5dedc: Finish the Porcelain restyle of the UI primitives.

  - Table, DataTable, Accordion, IDELayout, EmptyState, Skeleton, Stepper and the status update timeline use flat token surfaces, 1px borders, `bg-hover` / `bg-selection`, and square 4px step indicators. Clickable `DataTable` rows are now keyboard reachable (Enter).
  - `StatTile` renders its value through `KpiValue`; a tone now adds a status glyph next to the coloured number.
  - Every interactive primitive (Button, Badge, Input, Textarea, Select, Toggle, SegmentedControl, Slider, Tabs, Tooltip, Dialog and Sheet close buttons, menus, links, clickable rows) uses the shared `focusRing`.
  - `TabItem.href` renders a tab as a link (`<a role="tab">`) with the same keyboard and ARIA behaviour.
  - New `formatCompactAgo` in the shared formatting module; `FreshnessIndicator` uses it. `formatAgo` stays as a deprecated alias.
  - New Storybook "Foundations" page showing the design tokens.
  - The AI tool card shell is flat (no gradient or shadow).
  - Docs index regenerated for the theming page.

- fe5dedc: Problems, incidents, maintenance and announcements read the same way.

  - The page of an incident and the page of a maintenance have one layout: summary, status updates, links, affected systems, and last who can manage it. The name stands once, and the page keeps its place while it loads or fails.
  - A problem page has "Acknowledge" as its main button, says who handles it once, and a closed problem tells what happened. The list of problems has a search.
  - Incidents are sorted by urgency, maintenance by what runs and what comes next. Lists name two affected systems and count the rest.
  - The switch "Suppress notifications" is called "Hold back alerts". The editors mark each field that is missing, and their summary leaves the systems out until one is chosen.
  - Announcements use the same words in the list and in the editor: "Shown in", "Who sees it", and "Showing now", "Scheduled", "Ended", "Off".
  - A maintenance that is running shows the maintenance mark everywhere, also on public status pages. Lists show descriptions without Markdown signs, and a problem counts whole seconds.
  - New in `@checkstack/ui`: `EventDetailLayout`, `MetaLine`, `systemsColumn`, `shortSystemNames`, and `invalid` with `ariaDescribedBy` on `MarkdownEditor`.

- fe5dedc: - The picker for a new step shows names in normal type, and each description in full on a phone.
  - A card names its problem in normal type, and shows its kind only when that says more than its title.
  - The variable list no longer cuts names while there is room.
  - The "Open" icon is an arrow to the right, as the page opens in the same tab.
  - `resolveLocalResources` is exported for pickers that look names up themselves.
  - Long lines in the code editor wrap on a phone.
- fe5dedc: An `Alert` with a title and a description as direct children keeps them in one block, so a title no longer wraps after every word. A `VariableChip` can have a `label` that is shown instead of its name.
- fe5dedc: `confirmAction` knows four more questions: `makeTeamManager`, `changeRole`, `makePrivate` and `endPrivate`.

  A `Disclosure` row can put its badges under the label on a phone, with the new `stackTrailing`.

- fe5dedc: `ShownOnceDialog` takes `command.note`, shown right under the command, and wraps long lines of the command. `useConnectorSetup` takes `typeTitle`, the title of the first section when "Type" says too little.
- fe5dedc: Every switch has a name, the health-check notification default saves itself, and picked rules warn before they fail.

  - `Toggle` now requires an accessible name: `aria-label`, `aria-labelledby` or an `id` that a `<label htmlFor>` points at (new `aria-labelledby` prop). The switches that had none (strategy cards, script packages, automation dwell, rate, stop and wait options, anomaly settings, telemetry sources) are named after their visible text.
  - Settings > Health checks: the single notification default is a switch that saves on change (no "Save defaults" button) and reads "Do not notify when a system gets better but is not yet healthy" instead of "Suppress de-escalation notifications". `SettingsForm` gains an `autoSave` prop for this: it saves every valid change at once and renders no save bar (`SchemaForm` accepts `saveBar="none"`).
  - Rules: an empty number value shows the placeholder "number" instead of "0", so a new rule no longer reads as "Status code is 0". Picking a number from a response body or output (a counter such as `uptime`) adds a note that it will likely change between runs.

- fe5dedc: `useUnsavedChangesGuard` returns `markSaved()`. Editors call it after a successful save, so creating an incident opens it without a "Discard changes?" prompt, and scheduling maintenance opens the new window.
- fe5dedc: UI kit additions and fixes.

  - `NavBadge`: the one sidebar count badge (status glyph plus count; a glyph on the rail).
  - `Toggle` requires an accessible name by type; `CardTitle` takes `as`; `AccessDenied` takes `titleAs`; `useAnyModalOpen`.
  - `Tabs` scroll sideways on a narrow screen (`scrollLeftToReveal`); `DialogFooter` is sticky.
  - `ResourcePicker` placeholders use the right article ("Search for an environment").
  - `DynamicForm` applies schema defaults only when a key is missing (it fired on key order alone and dirtied pristine editors); new `applySchemaDefaults`.
  - `hexToHslTriple` and `hslTripleToHex` are exported.

- fe5dedc: `SheetContent` gains `side="bottom"`: a sheet that rises from the bottom edge, bounded to 88% of the visible viewport, for phone layouts. The default remains the right-hand drawer. New Storybook story.
- fe5dedc: Add `LocaleTabs` (the language strip of an editor whose texts exist once per language, keyboard navigable) and `VariableChips` (chips that insert a template variable at the caret), with Storybook stories.
- fe5dedc: `ColorPicker` shows an empty swatch and "Default" while no color is chosen, instead of black. `contrastRatio` is exported.

  The summary of an `EditorSaveBar` with a `publish` button gets a row of its own when the bar is too narrow for both.

- fe5dedc: A delivery channel says whether it works.

  - Notification routing shows **Working**, **Not working** with the reason, **Not set up**, **Off** or **On, not used lately**, read from the last deliveries. A channel that is on but lacks its server address no longer looks ready.
  - A strategy can say whether a valid config has all it needs, with the optional `isConfigured`. Email and Backstage do.
  - Adding a team channel asks for one thing at a time: no errors before you typed, one button for the code, and leaving asks only when something would be lost.
  - `ConnectionTestPanel`: `idleHint` takes JSX, and the button moves below the text on a phone. `EditorPage`: the next step of a wizard starts without errors.

  BREAKING CHANGES:

  - Each entry of `getDeliveryStrategies` has the new required fields `configured` and `delivery`. Add them where you build such entries yourself, for example in test data.

- fe5dedc: Add the shared step editor platform: `useStepList` / `StepList` (sortable list with stable keys, pointer and keyboard drag, Move up / Move down, duplicate, delete and screen reader announcements), `StepTypePicker` (searchable, tabbed listbox), `StepPanelProvider` / `StepPanelLayout` / `StepPanelPortal` (docked panel or bottom sheet), `StepTestDrawer`, `StepBadge` and `StepVariablesPanel`. The `${{ }}` template completion (`createTemplateCompletionProvider`, `createFieldCompletionProvider`) moves here with a pluggable field source and `stepVariableCompletionFields` for `${{ steps.<id>.<name> }}`. `ActionCard` gains `reorder`, `trailing` and `selected`. `DynamicForm` shows a validating JSON/YAML text editor for a plugin field kind with no renderer and passes the nested validation issues to contributed renderers.
- fe5dedc: A plugin can show its own logo without a core edit (H12).

  BREAKING CHANGES:

  - New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
  - `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
  - The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).

- fe5dedc: Label-like fields of slot metadata, IA nodes, settings groups and field hints are now `Text` (a plain string or a `defineMessages` ref), so a translation provider can be added after 1.0 without another definition change. Readers resolve with `resolveText` / `useText`.

  BREAKING CHANGES:

  - `@checkstack/common`: `IaLevel1Node.label`, `IaSettingsSection.label`, `SettingsGroupMeta.label` and the return type of `iaNodeLabel()` are `Text` (were `string`). `FieldUi.label/description/placeholder` and `FieldHelp.summary/details/example` are `Text`. The served JSON Schema keeps resolved strings; a message ref also records its key in the new `x-messages` hint.
  - `@checkstack/catalog-common`: `SystemTabMetadataBase.label`, `SystemTabEmptyState.title/description`, `SystemTabGlobalLink.label`, `SystemTabSectionMetadata.title`, `SystemActionState.label` and the `title` of the system settings and rail section slots are `Text`.
  - `@checkstack/healthcheck-common`: `EditorSavePart.label` and the `label` of `useEditorPartRegistration` are `Text`.
  - `@checkstack/triage-common`: `WallLinkViewMetadata.label` is `Text`.
  - `@checkstack/telemetry-common`: `SignalsExplorerTab.label` and `StreamSystemLinksSlotContext.title/description` are `Text`.
  - A plugin that reads these fields and renders them as a React child must call `resolveText(value)` first.

### Patch Changes

- fe5dedc: Add `renderPlugin` to `@checkstack/test-utils-frontend`: it mounts a frontend plugin's route, extension or any element with the app-shell providers (query client, router, API registry with mocked RPC clients, gate evaluation, `ConfirmProvider`, toasts, text resolver) and renders it as a persona (`adminPersona`, `userPersona`, `teamPersona`, `guestPersona`). `mockApi` supplies typed procedure mocks and `result.calls` records what the page called.

  The DOM test setup moves to the new leaf package `@checkstack/test-dom-setup` so `@checkstack/ui` and `@checkstack/frontend-api` can keep using it without a dependency cycle; `@checkstack/test-utils-frontend/setup` still works.

  The backend, frontend and common scaffold templates each ship one real test that uses the harness.

- fe5dedc: Add `HIDDEN_SYSTEM_LABEL` and `resolveSystemLabel` for pages that reference systems the viewer cannot read.
- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: You can see that an outbound proxy is stored, and remove it. After saving, the address with its password leaves the form and the page no longer says "Unsaved changes". An emptied "Bypass proxy for" list is saved as empty.

  For plugin authors: the read procedure of settings that have a secret field also returns `storedSecretFields`, the names of the secrets that hold a value. Pass it to `SettingsForm`, which then offers to keep, replace or clear each one.

- fe5dedc: A list that gets shorter than the page you are on shows its last page instead of no rows. The runs of health checks start at the first page when you change the environment, the source or the time range, and the drawer always shows its "Recent runs".
- fe5dedc: The limits of a trace stream hold, and very large traces open.

  - "Steps to keep per trace" holds over all deliveries of a trace, not for each one alone. The first step and the first failed step are always kept. Steps above the limit are not stored, but still count in the charts, the error state of the trace and the health checks.
  - Numbers of services and operations above their limits are counted together as "(other)", so totals stay exact and storage stays bounded. A check on one operation above the limit reads no data; raise the limit to see it on its own.
  - `getTrace` returns a bounded number of steps, with the first step and failed steps first. `spanLimit` says how many when the trace had more, and the trace view shows a note.
  - The waterfall draws traces of any depth.

- fe5dedc: Add contextual help to the config fields of every built-in automation action.

  - Each action field that needs more than its label now carries `x-help` (what it does, an example, how `{{ }}` templates apply, a common mistake). The automation editor shows it behind the "i" button and AI agents read the same text from `automation.getCapabilitySchema`.
  - `DynamicForm` now renders the help button for every field kind: pickers (with or without the template toggle), multi-type editors, secrets, booleans, arrays and JSON records, not only plain text, enum and number fields.
  - `getConfigMeta` merges metadata registered on an `.optional()` / `.default()` wrapper over the inner schema's metadata, so `withConfigMeta(requestTimeoutMs(), { ... })` no longer drops it.
  - The docs index reflects the extended `x-help` section of the config schema guide.

- fe5dedc: The automation editor no longer greets a brand-new draft with red errors. Field, trigger, condition and action errors appear only after the field or card was touched or after a save attempt (which reveals them all and focuses the first). The save-blockers button reads "N things to finish before saving" until then, then becomes a warning. Placeholders are prefixed "e.g." and `Input`/`Textarea` placeholders render in italic so they never look like entered values. `ActionCard` exposes `data-has-errors`.
- fe5dedc: Understand and test automations without leaving the editor.

  - Run page: a plain-language "What happened" panel (`explainRun`): trigger, filter with actual values, stopping condition, failed steps with a reason and a suggested fix, plus "Explain with the assistant" and "Check this event".
  - "Check an event" (`checkEvent`) shows why an event would or would not start an automation, using the last real event or a schema example.
  - Variable picker and `{{` completion show example values from the last run (redacted) or from the trigger schema, with a label saying which (`getExampleScope`).
  - "Test this step" (`testStep`): preview rendered inputs, dry run (actions declare `dryRun`, surfaced as `supportsDryRun`), or run for real after explicit confirmation. Runs as the automation's service account with operate access.
  - `useOpenAssistant()` in `@checkstack/ai-frontend` opens the assistant panel with a prefilled prompt and context; used by the empty state and "Ask the assistant to change this".
  - AI parity: the four new procedures declare `meta.ai`, with an "Explaining and testing automations" guidance section.

- fe5dedc: Shorten the expression-field hint to "Type a field path, no {{ }}." so it fits on one line under narrow condition fields.
- fe5dedc: Harden stored automation step credentials.

  - Changing a step's destination (the **Send webhook** step's URL) while keeping its stored secret now needs the global automation manage permission or `secrets.secret-reference.operate`; otherwise re-enter the secret. This matches the health-check rule.
  - A GitOps `Automation` spec with a literal secret value is still applied, but its sync status shows a warning to move the value to a `${{ secrets.<name> }}` reference. Kinds can report such warnings with the new optional `context.addWarning`.
  - Secret form fields show a stored secret as **Stored secret** with **Replace** and **Clear** instead of the internal marker (`isStoredSecretMarker` in `@checkstack/common`).
  - The AI assistant is told to keep stored-secret markers as they are and to use secret references instead of literal tokens.

- fe5dedc: Faster first load on slow links: inline small shared chunks (about 570 boot requests become about 190, with a build guard that fails if a singleton module is duplicated), `modulepreload` the App chunk and start the session request at HTML parse time (reused by the auth client, one request), load `rehype-raw` (parse5), Ajv and `fast-xml-parser` on first use, and align `lucide-react` to one version.
- fe5dedc: The result viewer's screenshot strip draws a placeholder tile (same size as a picture, with the reason, e.g. "No screenshot: larger than the 180 KB limit") for a screenshot that was not kept, instead of leaving it out. The lightbox steps over placeholders.
- fe5dedc: The editor save bar no longer opens with "Fix before saving" on an untouched form (connector setup pages and every other editor on the kit); blockers list once something is edited or a save was attempted. Adds DateTimeText, and the heartbeat strip shrinks and clips instead of overflowing its row.
- fe5dedc: Found by running the browser check editor against the real `checkstack-browser` image.

  - A run with per-step screenshots failed with "Output validation failed": a screenshot's result-section id carried its (up to 200 character) caption, past the 100 character id cap. The id is now short (`<item>:screenshots:<n>`) and the caption stays in the label.
  - The browser image deleted every `test` folder in `node_modules`, including Playwright's own `lib/mcp/test`, so every browser run failed with "Cannot find module './mcp/test/browserBackend'". The strip now skips Playwright.
  - An acting step's element box is measured before the action, so the step drawer now draws it on the page BEFORE the step (and shows the page after it) instead of on the page after.
  - The editor shows why a test could not run next to the Test steps button, and exports the check's device as the recording's viewport (the device presets now live in `@checkstack/healthcheck-browser-common`, one table for the backend and the editor).
  - The result viewer's number keys now select display entries (a screenshot strip is one tab).

- fe5dedc: Small buttons, chips, presets and switches keep their compact look on phones and tablets instead of growing into tall boxes, and text links that stand alone are now as easy to tap as buttons.

  For plugin authors, `@checkstack/ui` has three new classes: `touchTargetSmall` and `touchTargetTiny` for a small control with a border or fill, and `standaloneLinkClass` for a text link outside a sentence.

- fe5dedc: Pin lucide-react in `@checkstack/common` to the exact version again (1.33.0). Its published icon-name type comes from lucide's icon list, so a range let external plugins resolve a newer lucide with renamed icons and fail to typecheck. A repo test now requires an exact pin. Also make the validator-loading test independent of which test loaded Ajv first.
- fe5dedc: `ConfirmationModal` (and `useConfirm`) render a rich `message` / `description` in a `<div>` instead of the dialog's `<p>`, so paragraphs, lists and checkboxes in it are valid HTML and React no longer warns about nesting. A plain-text message still renders as a paragraph.
- fe5dedc: Never deliver a notification to the literal contact "undefined". A user-config channel whose field was never filled (for example a Telegram chat id) is now skipped instead of sent to a stringified missing value. Backstage users who never saved an entity ref are no longer skipped: the Backstage channel falls back to the user's email, so its email-derived entity ref is used.

  SAML sign-in no longer turns a null or object attribute value into the text "null" or "[object Object]". Three UI spots with the same pattern are fixed, and a repo-wide guard test forbids `String()` of a possibly-missing value.

- fe5dedc: Count nouns are now pluralised through `countLabel` instead of a hard-coded
  plural, so the UI never prints "1 runs", "Delete 1 systems", "1 spans" or
  "1 records".

  `@checkstack/common` exports `countLabel({ count, singular, plural? })`, which
  returns "1 run" / "3 runs" (the plural defaults to the singular plus "s";
  irregular nouns such as "series" pass `plural` explicitly). Every frontend,
  common and backend surface that interpolated a count before a plural noun now
  uses it, and the delete-confirm dialogs read "Delete this system?" instead of
  "these 1 systems". A new `scripts/count-plurals.test.ts` guard fails on any
  count interpolation followed by a plural noun in a frontend or common source.

- fe5dedc: Count wording and shared test helpers: counts in the secrets backend switch notice, the anomaly headline and the sign-in method user count use `countLabel`, and the connection test duration uses the shared `formatDuration` (so 1250 ms reads "1.2 s"). `@checkstack/test-utils-backend` now exports `runProbe` (drives a strategy and collector the way the executor does) and `createVendorRedirect` (test-only fetch origin redirect) instead of per-plugin copies.
- fe5dedc: Client-side ids (chat messages, dashboard panels, toasts, in-memory queue job ids) come from the CSPRNG instead of `Math.random`.
- fe5dedc: The chart series legend and the result viewer timing tables scroll sideways through `TableScroller`, like every other table.
- fe5dedc: Saving or testing the queue or cache settings with the password field left empty uses the stored password. Before, the connection test failed, or the running instance switched to a connection without the password. The settings page now says that a password is stored, and the API no longer sends the submitted password back.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: When you save an editor with a missing value, the cursor reliably lands in that field, also when its section is still opening. It no longer jumps back there while you type in another field.
- fe5dedc: Editor fixes found while verifying the SLO, dependency, incident and maintenance editors.

  - `DurationInput` no longer offers units finer than its `min`: the maintenance window duration (at least one minute) is typed in minutes, hours or days, not milliseconds or seconds.
  - The add-dependency form drops a "Circular dependency detected" panel once another upstream system is picked, instead of blaming the new choice for the old rejection.

- fe5dedc: Forms and editors fit a phone, and lists look alike.

  - The save button of an editor always shows its whole label; "Create source" was cut on a 320 px wide phone.
  - The buttons of a status page block stand below its name on a phone, so the name is no longer broken into syllables.
  - "Learn more" in a help text no longer leaves a gap between two lines on a phone.
  - "Send code" keeps its icon and its width beside the channel user field.
  - The list of connections has the same frame as every other list.
  - The label of the tile "With errors (24h)" of a trace stream fits its tile.

- fe5dedc: Small visual fixes from the last look at the whole app.

  - A dialog with a form no longer has an empty strip below its buttons.
  - The chosen tab is fully visible on a phone; the arrow at the edge no longer covers it.
  - The outline that shows where a settings link leads goes away when you follow the next link.
  - Assistant memories stand on cards like other lists, and their labels are readable.
  - A job that is about to run says "now" instead of "just now".
  - A clean-up that found no files says "nothing to delete".
  - The description of an on-call schedule or an escalation policy says that it is optional.

- fe5dedc: When you choose another type on a settings page, such as another store for secrets, the settings of that type are open right away. Before, you had to expand every section first.
- fe5dedc: Lists and editors fit a 320 px wide phone.

  - The toolbar of a Markdown field takes a line of its own instead of four short ones beside "Write" and "Preview".
  - A long group name in the systems list is cut inside its card; it ran past the edge of the screen.
  - The number of systems in a group no longer touches "1 down, 2 degraded", and the group name keeps its width.
  - The time labels under a health check strip do not overlap: a phone shows every second one.
  - The reason why "Edit" is disabled stands below the buttons of a card, not in a column of two words.
  - The time range of a maintenance window wraps inside its card.

- fe5dedc: Pages no longer contradict themselves in a few places.

  - "Check an event" says that the last event started the automation when it did. Before, it could say that "Incident opened" did not match an incident that had just started a run.
  - A check that has not run yet shows "No data" on the Overview of a system, not "Up".
  - The settings of a health check on one system name the anomaly switch by what it does: "Watch this system for anomalies".
  - Section headings in that panel have the same size as the ones around them.
  - The settings of the "AI analysis" step have plain names: "AI connection", "Model", "Skill" and "Rounds at most".
  - A check that runs once a day says "about 1 run a day".

- fe5dedc: The search field above a list is wide enough for "Search maintenance windows", which was cut off. In the header of a run, the "More actions" button stays next to "Run again" instead of wrapping onto a line of its own.

  The title of an editor section without a description stands level with its toggle.

- fe5dedc: The first click on "Create" or "Save" in an editor always counts. Before, a field that showed its error at that moment could push the button away from under the mouse, and nothing happened.
- fe5dedc: Two short texts say what they mean.

  - The times next to the steps of a check read alike: "10 s" under "1.2 s", not "10 seconds".
  - An on-call alert at the last step of a policy that repeats says "Starts over in 6 min". Before, it promised a next step that the policy does not have.

- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: `DurationInput` ignores an empty unit choice from its select. Inside a form the select could report an empty value while the form seeded its defaults, which wiped the value (the GitOps provider editor opened with an empty "Sync every"). The sandbox policy's "When a layer can't be enforced" and "Network egress" descriptions are plain sentences now; the choices carry their own labels.
- fe5dedc: `registryConfig` accepts `typeKey` (a sibling key naming the part) for configs inside array items, and the AI dry run validates such configs per item. `field.duration` accepts `integer: true` to keep a whole-unit field whole. `DynamicForm` accepts `idPrefix`.
- fe5dedc: Step run times in the step editor badge now come from the shared duration formatter, so they read like every other duration (for example "12 seconds" and "2 minutes" instead of "12 s" and "2 min").
- fe5dedc: Fix problems found while testing the new health check editor in the browser.

  - Editor: a system shows the Unsaved dot while its sheet has unsaved plugin sections, such as an anomaly exception.
  - Editor: deep links to a tall section, such as `#hc-section-more`, scroll its heading into view.
  - Editor: Ctrl/Cmd+Enter in the Test drawer runs the test without also opening the focused system picker.
  - Editor: the section reveal and the edited name survive a draft reset, and the Test panel docks with a bounded height.
  - Anomaly exceptions: a system without its own exception now shows the check defaults instead of the platform defaults.
  - Draft summary: reads "runs an HTTP/HTTPS check", uses a lowercase quantifier in the middle of a sentence, and marks Optional rules.
  - Result viewer: the "Rules" header and the live announcement count an Any-of or None-of group once, by its outcome, so a passing run no longer reads "1 failing".
  - Result viewer: switching sections with 1-6 moves focus to the section tab, so later shortcuts keep working.
  - Result viewer: numbers in the value tree use the foreground color.
  - App shell: the main area is a positioning context, so absolutely positioned overlays stay inside it.

- fe5dedc: Fix test and result surfaces found in a browser pass.

  - `extractErrorMessage` never returns a blank string. An error with an empty message (an SMTP connect refused on both `::1` and `127.0.0.1`) now falls back to its inner errors, cause or code, so a failed notification test shows why.
  - The notification channel card shows a failed test even when the channel returns a blank error.
  - Telemetry "Test connection" hides its verdict once the tested config is edited.
  - The pattern builder labels its samples "Example matches (3 of 6)" when there are more matches than samples.
  - Result viewer headers wrap the summary onto its own line in a narrow panel instead of truncating it to one letter.
  - A templated JSON body (`{ "title": {{ x | json }} }`) reopens in the JSON editor, not as plain text.
  - "Test this step" is shown for actions with a multi-type body, such as the webhook.
  - `createAutomation` and `updateAutomation` reject a step config that breaks its action's schema, listing every issue, as `validateDefinition` reports it.

- fe5dedc: HeartbeatStrip carries `data-testid="heartbeat-strip"` so layout guards can find it.
- fe5dedc: `HoverFlyout` no longer closes when the pointer crosses the small gap between a rail entry and its submenu. The gap is now transparent padding of the flyout instead of a margin, so the hover never breaks on the way across.
- fe5dedc: "No owning team" is now the one label for something no team owns, on every page. `@checkstack/common` exports it as `NO_TEAM_LABEL`, with `owningTeamSummary` for the closed "Owning team" section of an editor. The owner badge stays empty while the owner is still loading or could not be read, instead of claiming that there is none.
- fe5dedc: Home's lower band no longer shifts when the queue's first answer lands: the shell holds it back until the top band reports its data settled (`useReportHomeTopSettled` / `useHomeTopSettled`, error and denial count as settled, with a 3 s timeout so a section that never reports cannot hide it forever), and the pinned-dashboards skeleton now matches its most common answer. Tip banners (the late-arriving "What an incident is" card that pushed `/incidents` and `/health-checks` down on a slow connection) reserve the height they took last time on this device, or a typical banner's height on a first visit, while their answers load. Markdown with embedded HTML leaves the raw HTML nodes out until the lazy parser is ready (never as literal text), and the incident, maintenance and status-page event pages preload the parser (`preloadMarkdownHtml`). The static-asset guard now also proves the immutable header and the hard 404 by behaviour.
- fe5dedc: On a phone, a list row leaves out a fact it has no value for, for example the reason of a run that passed.
- fe5dedc: A list row on a phone has no empty strip when the reader may use none of its actions.
- fe5dedc: A "Learn more" link that stands alone above a field has the full height for a finger, so a tap no longer lands on the field.
- fe5dedc: A stored secret that is a web address can be removed in a form. The removal was reported as a badly formatted address, so the form could not be saved.
- fe5dedc: A list option's highlight is no longer moved by a `mouseenter` the author did not cause. A browser also delivers `mouseenter` for an option that merely comes to sit under a pointer that has not moved, which happens routinely: a popover opens under the cursor left on the button that opened it. The `#` mention picker, `ResourcePicker` and the secret-name combobox in `SecretEnvEditor` all honoured that event, so they silently highlighted a record nobody had pointed at - and the next `Enter` inserted that record instead of the first suggestion. All three now move the highlight on `mousemove`, which fires only for real pointer movement, so hover-to-highlight still works. `scripts/no-hover-highlight.test.ts` guards the pattern repo-wide.
- fe5dedc: Selects show their placeholder muted, like every other empty field, and generated forms no longer mark a switch as required.
- fe5dedc: Integrate the result viewer with the 1.0 line.

  - `defineCollectorResult` types the EXPLICITLY declared assertable fields: a default rule or a `contract.rule({ ... })` on a field that is not declared assertable does not compile, and `AssertableFieldOf<typeof contract>` names the declared fields.
  - One rule validator for every path (editor, `validateConfiguration`, `healthcheck.propose`, GitOps `Healthcheck`, create and update): it also rejects an operator that does not fit the field's kind and points to the JSON field for an unknown field.
  - `getDetailedHistory` takes `verdictFilter` (`failed` or `transport`) and `failingRuleKey`, applied in SQL, so the runs viewer's verdict and failing-rule filters count and paginate on the server.
  - Health-check problem evidence lists only the rules that decided the verdict, tagged when degraded; a degraded verdict opens a warning problem.
  - The result viewer's body-parser web worker is bundled again in production builds (its URL keeps the `./` prefix Vite needs).

- fe5dedc: Fix the bottom of every page sitting under the browser toolbar on phones. On Firefox for Android (and other mobile browsers) the last row of a page, such as Home's "Customize home", was hidden behind the browser's bottom toolbar and the system gesture bar and was hard to reach. The app, kiosk, sign-in and status-page screens now size to the visible viewport instead of the full-height one, the page reaches under the system bars and keeps its content and the bottom bars (save footer, toasts, drawers, the Test panel) clear of them, and the loading screen matches. Desktop layout is unchanged.
- fe5dedc: Porcelain visual sweep of the shared primitives: popovers use the one floating shadow (`shadow-float`), resting surfaces lose their shadows, and pills become 4px boxes. `ChartCard` / `chartCardChromeClass` render a flat card (no gradient, no layered shadow; the `isLowPower` option is kept but no longer changes the result). `TerminalFeed` becomes a theme-aware inset well with status-token symbols (info is neutral) instead of the hard-coded dark window. `LoadingSpinner` and the `SubscribeButton` loading state use the open-ring spinner icon, the IDE tree's validation dot is a `StatusGlyph`, the selected IDE tree node uses the selection tint instead of a left stripe, Markdown blockquotes use a 1px rule, `Toggle` and `Slider` use square-cornered tracks and thumbs, the user menu marks its avatar with `data-avatar`, and the remaining uppercase eyebrows (menu labels, script test panel, IDE tree sections, waterfall headers, template suggestions) become sentence-case muted labels; the request waterfall's "Slowest" marker is a degraded-text word instead of a tinted chip. No prop or export changes.
- fe5dedc: The phone call channel shows the field for your number again. A setting whose value is tidied up after typing (`.transform()`) kept its label but lost its input. A form now says so when it cannot draw a setting, instead of leaving it out.
- fe5dedc: Accessibility: `VirtualList`'s scroll region is keyboard-focusable, and `GraduatedScale` / `SloScale` render as a labelled image instead of a `meter` when there is no data (a meter requires a value).
- fe5dedc: Accessibility: `Tabs` buttons carry `id="tab-<id>"` so `TabPanel`'s `aria-labelledby` resolves, and `SettingsPageLayout` wraps a tabbed page's content in the `TabPanel` its tabs point to.
- fe5dedc: The per-system state badges (incident, anomaly, maintenance, health, SLO, dependency) now render the Porcelain `StatusBadge` (glyph plus word) driven by `StatusKind` instead of the icon-only `StatusIconChip`. `@checkstack/catalog-common` gains `systemBadgeOrderClass` so the most urgent badge stays leftmost. Grey status stripes are gone from incident and maintenance cards and rows, and the status page section headers and the announcements widget heading are sentence case. `StatusIconChip` is marked `@deprecated` (no in-repo consumers left).

  Upgrade notes (not a breaking change to any package API):

  - `getIncidentSeverityAccentClass` (incident-frontend), `getMaintenanceToneAccentClass` (maintenance-frontend), `resolveSectionTone` and `SectionTone` (catalog-frontend) are removed; `getBadgeTone` (dependency-frontend) is replaced by `getBadgeStatus`, which returns a `StatusKind` or `neutral`; `resolveHealthBadge` (healthcheck-frontend) returns `status: "degraded" | "down"` instead of `tone`.

- fe5dedc: Porcelain visual-rule cleanup (new eslint checks): Class-only Porcelain cleanup: tinted primary fills on the slider track, dynamic option selection and user menu become neutral tokens; terminal warning symbol is plain text; documented the colour-input default. Eyebrow labels on AI cards are sentence case at normal tracking. Field override editor labels are sentence case at normal tracking. HTTP method tokens are marked monospace. Editor eyebrow labels are sentence case at normal tracking. Incident detail section heading is sentence case at normal tracking. Metric detail section labels are sentence case at normal tracking. Footer text no longer uses an emoji. Execution panel warning no longer uses an emoji glyph. OAuth shared-target warning no longer uses an emoji. Achievement badges and the milestone feed use lucide icons instead of emoji, labels are sentence case, and streak flames use status tokens. Getting started card uses a neutral surface instead of a tinted primary fill. Selected states use neutral hover fills instead of tinted primary fills. Lock banner uses a neutral surface instead of a tinted primary fill. Pattern chips and selected rows use neutral fills instead of tinted primary fills. Upcoming maintenance panels drop the hand-rolled shadow. Banner uses rounded-lg and the legend dot uses a neutral token.
- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: Opening a health check run keeps the run history as it was: its filters, page, date range and scroll. Routes that render one page now share a page component (the shell reuses it for routes that pass the same `load`), so moving between them no longer remounts it; the runs list also keeps its page in the URL. Tab strips that overflow get scroll chevrons and scroll sideways with the mouse wheel, and the result viewer shows numbers without floating-point noise (`407.4`, not `407.3999999999995`).
- fe5dedc: Four upgrade steps that lost something on a real 0.149.0 database now move everything over:

  - Script package archives stored in Postgres are imported. The import looked for the old table under a wrong name, so every package had to be downloaded again, which fails without internet access.
  - Every notification subscription becomes a follow. The alert types converted at the same time and could deadlock; the one that lost kept no followers until the next start. The conversion is one statement per alert type now and runs one at a time across instances.
  - The members of an untouched "Users" role move to Viewer, as announced. The role counted as customized because it held the permission of the removed catalog views. An instance that went through a release candidate is repaired on its next start.
  - A script step that returns `{ externalId }` reports its reference again.

  An upgrade that is rolled out pod by pod disturbs less:

  - Several pods of the new release can start at the same moment. Before, they could collide while creating the built-in roles or the plugin list, and all but one exited and had to be restarted.
  - Pods that start together wait until the script package archives are moved. Before, a pod that did not wait could stay without its packages until the next start, and scripts failed on it.
  - As long as a pod of the old release still runs, people keep their access and their messages on it. The converted grants stay readable for it, somebody who registers through it gets the Viewer role, and a stored setting keeps its old version until somebody saves it.

  Found on the way:

  - The queue and cache settings show the stored connection again instead of an empty form.
  - The example automations for health checks, maintenances and catalog metadata are offered again. They were checked before the actions they use existed.
  - A problem of a check that could not run names its environment instead of showing an id.
  - A plugin installed for an older release appears in the list of what changed, with the way to fix it.

- fe5dedc: Security: bump vite to ^8.3.7 (CVE-2026-140097) and semver to ^7.8.6 (CVE-2026-137201). bullmq moves to ^6.7.14, which depends on the fixed semver, so no override is needed. New plugin scaffolds pin the fixed vite.
- fe5dedc: `SegmentedControl` is never wider than its container. When its segments do not fit the available width (a phone, a narrow column) it renders the same choice as a dropdown with the same options, disabled state, titles, accessible name and `onValueChange`, and returns to segments once they fit again. It measures the segment row (with a few pixels of hysteresis against resize loops) before paint, and keeps segments where there is no layout (tests, no `ResizeObserver`). `segmentedFits` is exported as the pure fit decision. `LocaleTabs` now scrolls sideways instead of overflowing when it has more languages than room.
- fe5dedc: Selecting an option no longer changes a selection control's size, so nothing around it reflows. The Backstage "Links" card's "Claimed by annotation | Suggested | Rejected" switch jumped between its own row and the title's row because the selected segment was bold (and so wider) and the section header wrapped at that width.

  - `SegmentedControl`, `Tabs`, `DurationInput` presets and `Stepper` (titles and indicators) keep one font weight in every state; selection is shown by fill, colour, underline or border colour only.
  - `DataTableFilterBar` pills: unselected pills carry a transparent 1px border, so selecting one no longer widens it by 2px.
  - `SettingsSection` header: the title block has a fixed 16rem flex basis, so whether the actions share the title's row depends only on the card width, not on the description length or the actions' content.
  - New guard `selection-stable-size.test.tsx` (with `sizeAffectingClassDiff`) asserts that selecting an option adds or removes no font-weight, padding, margin, border-width, text-size or size utility in any of these controls.

- fe5dedc: Use sentence case for the remaining Title Case labels ("Affected systems", "Keep current", "Add update", "Add item", "Auth token"), and call the satellite list's token action "Rotate token", matching its dialog and the GitOps kind docs.
- fe5dedc: Settings sub-routes keep their own title. A page under a settings page that is not one of its sections (for example `/settings/plugins/install`, `/settings/plugins/events` or `/settings/integrations/<provider>`) showed the parent page's title and description, so the plugin install wizard read as "Plugins" and a provider's connections page lost the provider name. `SettingsPageView` gains an optional `subRoute` flag, set by the settings shell, and `SettingsPageLayout` then shows the title and description the sub-page passes.
- fe5dedc: Fix three layout problems in shared components:

  - `Alert`: text placed directly inside it stays one block. Before, a sentence with a link or inline code broke into one narrow column per element.
  - `CodeBlock`: a long line scrolls inside the block instead of widening the dialog around it.
  - `SegmentedControl`: status glyphs keep their own size, so the icons in one control match.

- fe5dedc: Slim the account menu to a single column: Settings, Help (Open the tour, Documentation), About and Sign out. Profile, Notification preferences and Appearance are reached through Settings (the menu header still links your profile). The tour chapters are listed in the tour panel instead of the menu, and the lightbulb and tooltip legend moved to Settings > Appearance > Tips, next to "Show tips again".
- fe5dedc: Fix wide gaps in mono text ("Down for 6 s", "04:21 PM") with a new `tightenSpaces` helper, drop the empty line under the wall-link Name field (the error is now out of flow), and add a `TopAnchored` Dialog story.
- fe5dedc: The date and time picker follows its value: clearing it or choosing a preset updates the fields, and a rejected value is taken back when you leave the field. A year still being typed no longer produces a date. Days outside the minimum and maximum are disabled, and a typed date outside them is flagged.
- fe5dedc: A key-value row you are still typing stays when the form renders again. In the resource picker, Enter does nothing until the list matches the text you typed.
- fe5dedc: `IdText` takes a `kind` (`quote` by default, `key` for a human-readable key that is never a UUID). The id-leak guard flags a UUID inside a `key`.
- fe5dedc: The sidebar shows a chevron on the active group too (group toggles use `useDisclosure`, so `aria-expanded` and `aria-controls` are real) and the active group can be folded for the current visit. Three settings pages no longer repeat their title in a section card (Announcements, Secrets, Wall links). A sortable dashboard table header is a real button with `aria-sort`, and the automation "Continue on error" toggle is a labelled checkbox. Every other clickable `div`/`tr`/`span` is either operable from the keyboard or carries a `clickable-ok:` justification, enforced by `bun run check:disclosure`.
- fe5dedc: One name per check type and schedule, a hint for systems without checks, and a run detail without repeats.

  - New `checkTypeLabel` and `scheduleLabel` (healthcheck-common): a check is named after the type the user picked ("Website or API", "TypeScript script", "Shell script") in the editor title, the check list, its type filter and the system drawer (which showed the raw strategy id), and schedules read "Every minute" everywhere instead of "Every 60s".
  - Systems list and configure mode: a system without a health check says "No health checks", with an "Add check" link (prefilled with the system) for callers who may add one, instead of a bare "No data".
  - Run detail: the timing shows each phase once (bar and duration on one line, then the total) instead of bars followed by a table of the same numbers, and the value tiles that repeated every field below the result are gone.
  - `ResultViewer` names each check item that failed (could not run, or returned its own failure) with its message (`itemErrors`), above the rules.

- fe5dedc: The health-check test panel fits a laptop screen.

  - Below 1536px the test drawer starts at 40% of the window, can be resized by dragging (or arrow keys on) its top edge and maximised, and keeps its system, environment, "Run from" and Test now on one row. The "graded live" hint is one dismissible line instead of a box.
  - While the drawer is open the save bar shrinks to one row, so the editor keeps its room.
  - The "Add rule" popover of a picked value flips above the value instead of opening below the screen edge.
  - A saved check's per-system status list scrolls after a few rows instead of pushing the editor down.

- fe5dedc: Test now no longer says "Passed" for a script check that returned `success: false`, threw or did not compile. A check item that could not complete now fails the test with its own message, exactly like a real run.

  - New shared `gradeCheckItem` / `collectorErrorOf` / `COLLECTOR_ERROR_KEY` in `@checkstack/healthcheck-common`: the run executor, satellite ingest and the editor's live re-grade all grade a check item through it.
  - `ResultEnvelope` gains an optional `itemErrors` list (items that could not complete, with their why); the health-check run envelope fills it.
  - The test panel says "Check completed" instead of "Request completed" for every check type, and the rule verdict chip no longer puts a space before its comma ("Passes, got 200").
  - The inline script starter no longer greets an empty system name in a test without a system.

- fe5dedc: The automation editor shows "General" once, the dependency map legend starts collapsed, a value in a test result opens its rule popover on the first click, and a dialog's sticky footer covers the bottom padding.
- fe5dedc: `StrategyConfigCard` lays out for its own width: on a narrow card (a phone, or beside the tour panel) the badges and description wrap and Set up and the switch move to their own row.
- fe5dedc: `VisibilityBadge` keeps its label on the foreground colour so the 10px text meets AA contrast on the tinted chip in both themes; the glyph carries the status hue.
- fe5dedc: Fix the command palette (and any other shell chrome) losing its state right after page load. The shell mounted before the auth plugin replaced the placeholder AccessApi, and that swap remounts everything below `PlaceholderApiBoundary`, so a palette opened in that window closed itself. The shell now mounts only behind `AccessApiReady`, once the swap has happened. This also removes the vite pin: vite is back on `^8.4.0` (the pin was a workaround; vite 8.4's chunk timing only made the race frequent). The SSH test helper now trims command output like the production SSH client, so collectors parse the same output in integration tests as in a real run.
- fe5dedc: A generated form no longer says "Optional" on a field that only some choices show. The API key of "Sign in with: API key" is needed there, but was marked optional.
- fe5dedc: Save pressed right after a form opens no longer does nothing: it waits until the form can be checked, then saves or jumps to the first problem.
- fe5dedc: Queue and cache settings say how things are, in plain words:

  - One line shows the state ("Working, 12 jobs waiting") and at most one notice follows.
  - Before you save, one sentence says what happens to waiting jobs or to cached data.
  - The chosen queue and cache are shown by name instead of by their technical id.
  - Failed jobs fit a tablet without scrolling sideways. Entries and tips are under "Advanced".
  - "Queue lag" is now called "Too many waiting jobs".

  `registryEntryName` in `@checkstack/common` gives the readable name of a registered option.

  BREAKING CHANGES:

  - `@checkstack/queue-frontend` no longer exports `QueueLagAlert`. The queue page and the chip on Home show the same information.

- fe5dedc: A `Disclosure` whose label wraps to a second line on a phone is aligned left, not centered.
- fe5dedc: Fix the "Create a wall link" dialog swallowing the Home/Dashboard switch. The name field's validation message appeared on blur and a centred dialog re-centred as its pickers loaded, so the segment moved between mouse-down and mouse-up and the click was lost. The error line now reserves its space and the dialog is top-anchored (new `DialogContent` `anchor="top"` option for dialogs whose content grows after opening).
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/frontend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/template-engine@1.0.0

## 1.36.0

### Minor Changes

- 4df3788: `PageHeader` and `PageLayout` take an optional `leading` element that is shown
  in place of the page icon (for example a user's avatar). `PageLayout` now builds
  one header for its loading, access-denied and loaded states.

  The Profile page uses the shared `PageLayout` header (with the avatar initial in
  the `leading` slot) instead of a hand-built one, so it gets the same responsive
  layout as every other app page.

### Patch Changes

- 4df3788: Dashboards get freely sized widgets and layout elements.

  - Widgets keep the size you give them. `WidgetPanelOptionsSchema` adds `height` (`auto` fits the content, `fixed` keeps the resized height and scrolls inside); resizing a widget's height in edit mode switches it to `fixed`, and a **Fit / Fixed** toggle in its edit header switches back. Widgets can be resized down to 4 of 24 columns.
  - New built-in **Section header** (`dashboards.section`) and **Divider** (`dashboards.divider`) panels, added from a single **Add** menu (Panel, Widget, Section header, Divider).
  - `DashboardVisualizationMetadata` adds optional `minSize` and `chrome: "card" | "none"`; chromeless visualizations render straight onto the dashboard. `VisualizationProps` adds optional `title` and `description`.
  - The shared Tailwind preset (`@checkstack/frontend`) now includes `@tailwindcss/container-queries`, so components can lay out for their container (`@container`, `@md:...`).
  - The start-page widgets (system health, recent activity, welcome tip, announcements, upcoming maintenance) adapt to their widget's width, from full page to a sixth. `SectionHeader` wraps its actions under the title instead of squeezing it, and `TerminalFeed` truncates its title and tightens its text in narrow containers.

- 4df3788: `PageHeader` (and so every `PageLayout` page) now lays out cleanly at every
  width:

  - The title block keeps at least 16rem; when the actions do not fit beside it
    they move to their own line instead of squeezing the title to one word per
    line with the subtitle running under the buttons.
  - A toolbar wider than the page wraps its buttons, including a page's own
    `<div className="flex ...">` actions wrapper, so no page has to opt in.
  - On phones the title is left-aligned with the breadcrumbs and actions instead
    of centred.

- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
  - @checkstack/frontend-api@0.20.0

## 1.35.0

### Minor Changes

- 49cf0c7: Show every signed-in user how to connect their own AI agent to the MCP server.

  - New `getMcpConnectionInfo` query for any signed-in user, returning only whether the MCP server is enabled (the admin settings stay behind `getMcpOAuthSettings`). It is also an AI read tool.
  - New **Connect an AI agent** card on the Profile page, shown while the MCP server is on, with copyable setup for Claude Code, opencode, Codex, VS Code, the Claude apps and other clients. The admin **Connect a client** card on the MCP Server tab now shows the same per-client setup.
  - `CopyableValue` gains a `multiline` prop that keeps line breaks and indentation, for config files, and single-line values now wrap at spaces first (a command keeps its URL on one line) instead of breaking anywhere.
  - The "Connect an AI client over MCP" guide now covers each client, and the docs index reflects it.
  - Profile page: every section (account details, connect an AI agent, sessions) is now a plain card of the same width and header style under a page header, top-aligned so the page scrolls normally. Before, the cards had mismatched styles, and once they were taller than the screen the profile form was squashed to nothing and the top of the page could not be scrolled into view.

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0
  - @checkstack/frontend-api@0.19.2
  - @checkstack/template-engine@0.5.1

## 1.34.0

### Minor Changes

- adeafe0: Remove friction from the automation editor.

  - **Pickers instead of typed ids.** Every automation config field that holds a system, incident, maintenance, user, health-check configuration or dependency id (24 fields across incident, maintenance, health-check, dependency, catalog, notification and the built-in notify action) now renders as a searchable picker. Owning frontends contribute the resolvers through the new `AutomationOptionsResolverSlot` (`@checkstack/automation-common`), and each `*-common` exports its resolver name (e.g. `CATALOG_SYSTEM_OPTIONS_RESOLVER`). The automation editor imports no domain plugin.
  - **Pick or template.** In templating forms, resolver fields have a **Use a template** switch for values such as `{{ trigger.payload.systemId }}`. Templates, ids not among the options, and lists that fail to load (no permission) open in template mode, so the stored value is always visible (`PickOrTemplateField` in `@checkstack/ui`).
  - **Readable forms.** Fields without a `title` get a humanized label (`connectionId` becomes "Connection ID"), core action fields gained titles and descriptions, defaulted fields no longer show a required `*`, and the webhook action shows only the auth fields for the chosen method. `toJsonSchema` now carries config metadata onto primitive array items.
  - **Escape** in an autocomplete closes only the suggestion list. Before, it closed the surrounding sheet or dialog, and Escape's key-up reopened the list. Template inputs expose `role="combobox"` / `aria-expanded`.
  - **Save blockers in plain words**, e.g. "Add at least one trigger." or "Trigger 1: Project key: Replace the template placeholder REPLACE_PROJECT with a real value." Unfilled template placeholders now block Save and badge their card.
  - **Readable runs.** Runs are labelled with the trigger's name and their subject ("Jira Issue Lifecycle · OPS-42 · closed"), and steps with their action name and position ("Resolve Incident · Step 1 › branch 3 › step 1").
  - **Last run on the list.** `listAutomations` items carry `lastRun` (status, start, error), loaded in one `DISTINCT ON` query. The Automations list shows it, so failing automations stand out, and triggers show their display names.
  - **Run now** opens a dialog: choose the trigger and edit the event payload, pre-filled from that trigger's most recent run or a skeleton from its payload schema. Before, it always ran with an empty payload.

- adeafe0: Reference what an earlier run produced for the same entity.

  When a run has a context key (the entity its trigger is about: a system, an incident, a Jira issue), `artifacts.<actionId>.<name>` is now pre-filled at run start, and in the pre-run conditions gate, with the newest artifact that action produced for the same context key in an earlier run of the automation. In-run results still overwrite it. A lifecycle automation can therefore resolve, in the "issue closed" run, the incident its "issue created" run opened: `{{ artifacts.incident.incident.incidentId }}`, with no search and no hand-copied ids. Runs without a context key are unchanged.

  The automation editor's variable scope now also lists producers that are not upstream of the cursor (another `choose` branch), marked "From an earlier run for the same <context>". New `ArtifactStore.findLatestPerAction` (one `DISTINCT ON` query per run start, served by the existing context lookup index). `automationTemplateExtensionPoint` is now exported from `@checkstack/automation-backend` so plugins can contribute templates as documented.

  State and scale: the seeded values are read from the shared `automation_artifacts` table at run start, so every pod sees the same earlier-run artifacts.

  Editor support for referencing artifacts:

  - Every artifact row in the autocomplete and the **fx** picker, down to the leaf fields, names its source step: _From step "Create Incident" in this run_, or _... in an earlier run for the same issue_.
  - The inline autocomplete (`TemplateValueInput`) now shows the highlighted item's description below the list, instead of only in a hover tooltip.
  - A producing step's card shows its reference (`create → artifacts.open_incident`), and trigger cards show their `id`.
  - `DynamicForm` labels a field with its JSON-schema `title` (zod `.meta({ title })`) when present. `JsonSchemaPropertyCore` gained `title`.

  New trigger hook `projectPayload(payload, config)`: hook-backed triggers can shape the run's `trigger.payload` per automation after `evaluateConfig` passed. A throw skips the firing.

### Patch Changes

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [f99ca21]
  - @checkstack/common@0.24.1
  - @checkstack/template-engine@0.5.0
  - @checkstack/frontend-api@0.19.1

## 1.33.2

### Patch Changes

- 34f82c1: Security: remediate all fixable vulnerabilities flagged by the daily scan (#519).

  Lock-file refresh within existing curated ranges clears most findings (vite, undici, sharp, dompurify, fast-uri, brace-expansion, smol-toml, source-map-js, postcss-selector-parser, shell-quote, handlebars, @grpc/grpc-js, hono, storybook, sanitize-html). One curated range change: `nodemailer` 9 → 10 in `@checkstack/notification-smtp-backend` (all fixes for its 5 advisories live on the 10.x line; the plugin only uses `createTransport`/`Transporter`, verified against 10.1.7). Range floors re-pinned to the resolved minimums by `bun update -r`. Trivy fs scan now reports zero fixable findings.

## 1.33.1

### Patch Changes

- 68ef4b2: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.12.31 → 4.12.34 (CVE-2026-69207, CVE-2026-71848, CVE-2026-71850)
  - `js-yaml` 4.3.0 → 4.3.1 (GHSA-5p4m-2wfm-xmqj)
  - `postcss` 8.5.19 → 8.5.23 (CVE-2026-69153)
  - `brace-expansion` 5.0.8 → 5.0.9 (CVE-2026-69152)
  - `dompurify` 3.4.12 → 3.4.13 (GHSA-55q2-fjhq-7xh7)
  - `fast-uri` 3.1.4 → 3.1.5 (CVE-2026-18446)
  - `mermaid` 11.16.0 → 11.16.1 (CVE-2026-50159, CVE-2026-71436, CVE-2026-71437, CVE-2026-71439)
  - `nanoid` 3.3.16 → 3.3.18 (CVE-2026-67213)
  - `undici` 7.28.0 → 7.29.0 (CVE-2026-13697, CVE-2026-14643, CVE-2026-15157, CVE-2026-16728, CVE-2026-16729)

## 1.33.0

### Minor Changes

- c83d0d1: Render markdown wherever operator-authored content is shown, and give the status-update history its hierarchy back

  Two reported problems on the public status page, plus the same defect found in
  three more places while fixing them.

  **Markdown was not rendered.** Every one of these surfaces drew authored content
  with the INLINE `<Markdown>` component. That renderer exists for one-line
  summaries: it maps every paragraph to a `<span>` and registers no heading, list,
  blockquote, table, or code-block renderers at all. So an operator who wrote a
  structured post-mortem - a `## Impact` heading, a bulleted list of affected
  flows, several paragraphs - got one undifferentiated run of text with the
  paragraphs collapsed onto a single line. The markdown editor's preview had been
  showing them the correct rendering the whole time, because the preview uses
  `MarkdownBlock`. Now fixed in:

  - the public incident / maintenance detail pages (descriptions and updates),
  - the public status page's event widgets,
  - `StatusUpdateTimeline` in `@checkstack/ui`, which is the in-app "Status
    Updates" list on the incident and maintenance detail pages and inside their
    editor dialogs (edit-history snapshots too),
  - a health-check strategy's setup guide, which is long-form prose with numbered
    steps and code blocks,
  - an API-docs operation description.

  **The status label sat flush against the message.** In the public page's history
  list, an update's status change ("IDENTIFIED") is a small coloured label above
  the message. It was an `inline-block`, and because the message beside it was also
  inline, the two flowed onto the SAME line with nothing between them
  ("IDENTIFIEDWe have found the cause"). Fixing the markdown rendering is most of
  the fix - the message is a block element now, so it cannot share the label's
  line - and the label is additionally a `block` with its own bottom margin, so an
  entry reads status, then message, then timestamp.

  **The rail dot went near-invisible between status changes.** On the public page,
  an update that changed no status drew its dot in `bg-border` - all but
  invisible against the page - even though the event was plainly still in
  whatever status it had last been set to. The dot now shows the status IN EFFECT
  at that entry: a changeless update inherits the nearest change at or before it,
  and never a NEWER one (which would paint an update "resolved" green while the
  incident was still being investigated). Only an entry older than every change
  in the published window - possible because the widget caps how many updates it
  emits - falls back to the event's own tone, an incident's severity or a
  maintenance's status.

  The in-app maintenance timeline had the same hole, dropping to a flat grey
  between status changes, so the carry-forward (`resolveEffectiveStatuses`) lives
  in `@checkstack/ui` and both surfaces use it. `StatusUpdateTimeline` hands each
  dot the status in effect as `renderDot`'s new third argument - a caller holding
  one update cannot derive it, since it depends on the timeline's own sort order.
  The argument is additive, so existing `renderDot` callbacks are unaffected;
  in-app incidents already coloured every dot by severity and are unchanged.

  The public timeline was two near-identical copies, one in the widget renderers
  and one in the detail pages, which is how the same two bugs shipped in both. It
  is now a single `UpdatesTimeline` component used by both, with the widget passing
  the mention resolver from `StatusMentionContext` and the detail pages passing
  their own. Mention resolution is unchanged everywhere: a reference still links
  only when the viewer may open its target, and renders as plain text otherwise.

  The one deliberate holdout is the notifications list, where a body stays inline
  because that row is meant to be a compact one-liner.

## 1.32.0

### Minor Changes

- c38551f: Fix the `#` mention picker's placement, and let it reach descriptions and closed records

  Three reported problems with cross-entity mentions, all in the authoring half.

  **The picker was clipped by the editor.** It rendered as a `position: absolute`
  list inside the write pane, which put it inside the editor shell's
  `overflow-hidden` (that shell exists to keep the textarea's corners rounded). A
  picker taller than the field - the normal case, since the field defaults to
  three rows - had its top rows painted away, and it was drawn straight over the
  text being typed. It is now a Radix `Popover` anchored to the textarea, the same
  floating layer every other combobox in the kit uses: it portals out of the
  clipping ancestor, flips above the field when there is no room below, and
  inside a modal Dialog portals into the dialog content so the scroll-lock does
  not freeze its internal scrolling. Focus stays in the textarea throughout.

  Worth noting for anyone writing a similar guard: `toBeVisible()` cannot catch
  this. An ancestor's `overflow: hidden` clips painting without changing the
  element's layout box, so a fully clipped list still reports visible at a
  plausible size and position - which is how it shipped. The new e2e assertion is
  on containment and geometry instead.

  **`#` only worked in update messages.** Incident and maintenance DESCRIPTIONS -
  the same `MarkdownEditor`, on both the create and edit dialogs - swallowed `#`
  with no picker, leaving a literal `#Foo`. The asymmetry was invisible from
  either side, because the renderer had always handled descriptions (the
  description is one of the documents fed to `useMentionResolution`), so such a
  reference would have resolved fine on the detail page; there was simply no way
  to author one.

  **Closed records could not be mentioned.** The picker asked for open records
  only, so the moment an incident was resolved or a window completed, every
  reference to it became unauthorable - exactly when you most want one
  ("recurrence of #Checkout degraded" in the follow-up). Resolved, completed and
  cancelled records are now offered, and ranked strictly behind everything still
  live so they cannot crowd out active ones as they accumulate. Note the
  deliberate trade this makes: because active-first outranks relevance, hunting a
  closed record by name will not surface it while eight active records also match
  the query - a few more characters resolves it.

  `filterMentionCandidates` moves to `@checkstack/frontend-api`, next to
  `MentionSuggestion`. It previously existed as a byte-identical copy in
  `incident-frontend` and `maintenance-frontend`, untested in both; two copies of
  a ranking rule drift the moment one is tuned, and the picker would then order
  incidents and maintenances differently within the same dropdown.
  `MentionSuggestion` gains an optional `isActive`, which drives ordering only and
  is treated as active when omitted.

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/frontend-api@0.19.0

## 1.31.0

### Minor Changes

- 88f4333: Auto theme option, and fix Auto never updating

  The theme control is now a three-way Light / Dark / **Auto** selector. Auto
  persists `system` and follows the operating system's preference.

  This fixes two related bugs:

  - **Auto was a one-way door.** The backend, schema and `ThemeProvider` had always
    supported `system`, but both toggles were binary and could only ever write
    `light` or `dark`. Touching the control once destroyed a user's Auto
    preference permanently, with nothing able to write it back.
  - **Auto did not react.** `ThemeProvider` read `matchMedia(...).matches` during
    render with no listener, so a live OS light/dark switch did not repaint until
    something unrelated re-rendered. It now subscribes and repaints immediately.

  Theme resolution is extracted into a pure `resolveTheme` (exported from
  `@checkstack/ui`), and a value read from `localStorage` is now narrowed rather
  than cast - a hand-edited value can no longer put a bogus class on `<html>`.

- 88f4333: Link incidents and maintenances with `#` mentions

  Typing `#` in a markdown field now opens a picker over every mentionable record
  and inserts a reference. Referencing another record previously meant pasting a
  URL, which cannot be right everywhere: an admin URL is meaningless on a public
  status page, a status-page URL is meaningless in the admin UI, and neither works
  in an email.

  A mention therefore stores WHAT it points at, never where:
  `[Database upgrade](checkstack:maintenance/<id>)`. That is an ordinary markdown
  link - readable in the raw source, parsed unchanged by existing tooling - and
  only the href is resolved per render context.

  Resolution may REFUSE: a resolver returning nothing renders the label as plain
  text rather than a link. That is a confidentiality property, not a nicety - an
  internal-only incident referenced from a public status update must not become a
  link that confirms it exists. A renderer given no resolver links nothing.

  Incident and maintenance detail pages gained a **Referenced items** section,
  derived by scanning the authored markdown on each render. Nothing is stored
  twice, so an edit that drops a reference drops it from the list too.

  The platform owns the contract (`registerMentionRoutes` / `setMentionSearch` in
  `@checkstack/frontend-api`); each owning plugin registers its own type, so no
  plugin imports another. Search only ever offers records the caller may read.

  Scope: resolution is wired for the admin UI. Public status pages and notification
  bodies do not resolve mentions yet, so a mention renders there as plain text -
  the safe default above, not a broken link.

  Precisely: the admin resolver maps a well-formed reference to a route WITHOUT
  checking that the target still exists or that this viewer may read it, so a
  mention to a deleted or unreadable record links to a not-found or an access gate.
  That is deliberate - gating on the provider's fetched list would silently
  downgrade valid references to plain text (the incident search excludes resolved
  incidents by default), and silently dropping a valid link is worse than one that
  lands on a gate the backend already enforces. The confidentiality property is
  carried by the public renderers, which resolve nothing.

- 88f4333: Fix cross-entity mentions rendering as dead text everywhere

  Inline `#` mentions never became links - not in the admin UI, not on incident or
  maintenance detail pages, not anywhere. `react-markdown` blanks any `href` whose
  protocol is outside its safe list BEFORE the rehype plugins run, so
  `checkstack:maintenance/<id>` reached the anchor renderer as `""`. The renderer
  then saw no mention, took the ordinary-link branch, and emitted an `<a>` with no
  href.

  The failure was invisible: the label still rendered, nothing threw, and the page
  looked correct - only the link was missing. Two filters had to be widened, since
  either one alone still drops the href:

  - `urlTransform` now passes the mention scheme through and defers everything
    else to `defaultUrlTransform`, so `javascript:`/`data:` stay blocked.
  - The sanitizer's URL-protocol allow-list gains the same scheme, so it does not
    strip the href immediately afterwards.

  The mention href is never emitted to the DOM either way: the anchor renderer
  replaces it with a resolved in-app URL or renders plain text.

  `Markdown.mentions.test.tsx` pins the whole path from authored markdown to a
  rendered anchor, including that an unresolved mention stays plain text and that
  `javascript:` is still refused. The e2e that appeared to cover this asserted
  `getByRole("link", …).first()`, which matched the "Referenced items" chip - a
  plain router link that renders whether or not the inline mention works - so it
  passed throughout. It now asserts both links and their hrefs.

- 88f4333: Markdown editor with a live preview tab and formatting toolbar

  Markdown fields were plain textareas with a "Markdown supported" hint, so an
  author found out how their text rendered only after saving - or, for a
  notification, after it had already been delivered.

  New `MarkdownEditor` in `@checkstack/ui`: Write / Preview tabs plus a toolbar
  (bold, italic, link, code, lists, quote). Adopted by the incident and maintenance
  update forms and descriptions, and the announcement message.

  The preview renders through `MarkdownBlock` - the same component, remark/rehype
  chain and sanitiser used for the saved content. A second renderer here would be
  free to drift, and a preview that disagrees with the real render is worse than no
  preview.

  Toolbar marks toggle rather than only adding, and mark lengths are matched
  exactly so italic (`*`) never claims bold's (`**`) delimiters and silently
  downgrades an author's emphasis.

  Note for adopters: `MarkdownEditor` wraps its textarea, so `required` on it does
  nothing - gate submission explicitly instead.

- 56e5375: Migrate the frontend from react-router-dom v7 to react-router v8

  Resolves GHSA-qwww-vcr4-c8h2 (HIGH): React Router before 8.3.0 has an RSC-mode
  CSRF bypass that lets an action execute before the 400 response. Checkstack runs
  a client-side SPA (`<BrowserRouter>`) and does not use RSC mode, so the platform
  was not exploitable through it - but the advisory kept the dependency-graph
  security gate red on every pull request, and the fix is only available in the 8.x
  line, which the auto-remediation deliberately will not reach (it refuses major
  bumps).

  `react-router-dom` has no v8: it was folded into `react-router` in v7 and v8
  ships as `react-router` only. So this is a package swap rather than a range bump:

  - 31 packages now depend on `react-router@^8.3.0` instead of
    `react-router-dom@^7.16.0`, and 97 source files import from `react-router`.
  - The Module Federation host share, `optimizeDeps` and `dedupe` entries move to
    `react-router` (shared singleton `requiredVersion` `^8.0.0`). Remotes never
    shared the router, so the remote contract is unchanged.
  - The syncpack unified-range group tracks `react-router`, keeping the enforced
    single-range guarantee that a past four-range regression motivated.

  The API surface Checkstack uses is unchanged between v7 and v8 - `BrowserRouter`,
  `MemoryRouter`, `Routes`, `Route`, `Link`, `NavLink`, `useLocation`,
  `useNavigate`, `useParams` and `useSearchParams` are all exported by v8 with the
  same signatures - so no routing code changed beyond the import specifier. v8
  requires React >= 19.2.7, which the workspace already pins.

- 88f4333: Colour timeline dots, and fix the rail they hang from

  Status-update timeline dots were uniformly grey, so the rail carried no
  information. They are now toned:

  - **Maintenance** dots take the update's own status. Maintenance has no severity,
    so its lifecycle is the one coloured dimension and nothing competes with it.
  - **Incident** dots take the incident's SEVERITY, keeping status on a neutral
    pill. Incidents carry both an urgency and a lifecycle, and `status-tone.ts`
    gives the hue to the urgency - colouring both would put two competing scales on
    one row.
  - **Public status pages** now tone the dot to match the status label already
    rendered beside it.

  An update that changes nothing stays neutral, so a coloured dot always means "the
  status moved here".

  Also fixes the rail itself: it anchored its left EDGE at `left-4`, putting its
  centre at 16.25px while every dot centres at 16px, so each dot sat a hair off the
  line. The rail is now centred on the same axis, and a new exported `TimelineDot`
  owns the positioning so the four separate copies of that maths cannot diverge
  again.

### Patch Changes

- 88f4333: Cover the features that shipped on logic-only tests

  Inline mentions shipped completely inert while ~90 unit tests passed, because
  those tests proved the pure functions and nothing proved the render path. Four
  features carried exactly the same shape of coverage. Each now has a guard that
  was VERIFIED to fail when the thing it guards is broken.

  - **HTTP proxy.** `fetch({ proxy })` had never run: every test covered the URL
    we build, the SSRF host we guard and the field contracts, but no test routed a
    request through an actual proxy. A real proxy server now proves the request
    arrives there, that credentials are sent, that a 407 is a COMPLETED request
    (not a transport failure), that an unreachable proxy IS a transport failure,
    and that an empty templated proxy falls back to a direct connection.
  - **Status-coloured timeline dots.** The feature was `StatusUpdateTimeline`
    forwarding a caller's `renderDot`; the colour helpers were tested but the
    one-line forward was not. Now pinned, including per-item independence and the
    newest-first ordering a dot renderer must not assume away.
  - **System custom-field preview.** `SystemPreviewPicker` had no render coverage
    at all. Now covers the empty case, that the SELECTION is displayed, and that
    "No system" reports `null` rather than leaking the internal sentinel.
  - **Per-satellite offline threshold.** `computeStatus` is called from five
    places and a site that forgets the per-satellite value silently falls back to
    the global default, so the admin list, the entity read and the monitor
    disagree about the same satellite. A behavioural drift guard now drives the
    real reads with a heartbeat stale by the global default but fresh by the
    satellite's own threshold - and the shorter-threshold direction too.

  Tests only; no runtime behaviour changes.

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/frontend-api@0.18.0
  - @checkstack/template-engine@0.4.13

## 1.30.0

### Minor Changes

- be74b01: Converge the status-tone exceptions that turned out to be drift

  Reviewing the four "deliberate exceptions" left by the tone de-duplication, three
  were drift wearing a comment, and one was genuine.

  - **`neutralToneStyle` is now exported from `@checkstack/ui`.** Three plugins had
    each written out the same three muted strings by hand. It sits beside
    `pillToneStyles` rather than in it, because the absence of a tone is not a
    tone; `StatusPill`'s `tone="neutral"` renders it.
  - **Dashboard signals use the status ladder's blue.** In one record `error` and
    `warn` came from the ladder while `info` reached for the general-purpose
    `--info` accent - so the same "Watch" signal rendered in two different blues
    depending on whether you looked at the problem card, its chip, or the fleet
    header bar. All three now use `--status-info`, which is also the darker L45
    blue chosen precisely so its text stays readable on a light card.
  - **The system incident panel borders at `/20`** like every other tinted border,
    removing the last class-string divergence in the tone system along with the
    one-off map that documented it.
  - **The queue's neutral pills use the shared neutral.** Its KPI tile and its job
    state pill each carried a slightly softer private variant, so "carries no
    signal" looked like two different things on one page.

  The one genuine exception kept: `--info` and `--status-info` remain separate
  tokens. The first is the general semantic palette (alongside `--success` /
  `--warning`), the second the colourblind-safe status ladder with its own
  contrast rationale. Non-status surfaces - the `Alert` component, plugin-type
  chips - keep the general accent.

- be74b01: Make filtering part of the column contract

  Filtering now joins sorting and searching on `DataTableColumn`: providing
  `filterValue` is what makes a column filterable, with no separate boolean flag,
  exactly as `sortValue` makes it sortable.

  A status column already reads the row for `sortValue` and renders it in `cell`;
  declaring the filter there too means the value is stated ONCE, so the badge, the
  sort and the filter cannot drift apart. Previously the same value had to be
  repeated in a standalone facet.

  ```tsx
  {
    id: "severity",
    header: "Severity",
    cell: (a) => <SeverityBadge severity={a.severity} />,
    sortValue: (a) => severityRank[a.severity],
    filterValue: (a) => a.severity,
    filterOptions: SEVERITY_OPTIONS,  // omit to derive from the data
  }
  ```

  `filterOptions` is optional: omitted, the options are derived from the distinct
  values present in the data, sorted and labelled by the raw value. Declare them
  when the raw values are not what a person should read, when the order carries
  meaning (severity by impact, which deriving would sort alphabetically into
  critical / info / warning), or when an option must stay on offer even though no
  row currently has it.

  Options are derived from the FULL row set, never from what is currently visible.
  Reading them off the filtered rows would let selecting one option delete every
  other option, leaving no way back - the same reason a cell cannot simply publish
  its value upward: rows excluded by a filter never render.

  The standalone `facets` prop keeps its place for a dimension no single column
  owns - the catalog's group and tag filters match several values per row and
  narrow two different row types. Column-derived facets render first, in column
  order, followed by those.

  The announcements table is converted: its severity, status and visibility
  filters now live on the columns that display them.

- be74b01: Migrate the automation surfaces onto the shared filter bar, and dedupe useDebouncedValue

  Follows the native `DataTable` facet API with the first wave of migrations.

  - `DataTableFacet` gains `kind: "select" | "pills"`. A segmented pill row is the
    right control for two or three short options a reader benefits from seeing at
    a glance, and several surfaces had independently built one - so the shared bar
    renders that variant rather than forcing every list into a dropdown. Both
    variants share one state, sentinel and URL round-trip, and the pills set
    `aria-pressed`, which two of the hand-rolled groups they replace had omitted.
  - `parsedFacetValue` reads a facet's selection back as a domain value by parsing
    it against the schema that defines it. Facet state is stringly-typed because
    it round-trips through the URL, but a server-side filter needs the narrow union
    its query input declares; parsing rather than casting means a stale link
    degrades to unconstrained instead of smuggling an unknown value into a request.
  - The automation list and run-history pages drop their hand-rolled status pill
    rows for the shared bar. Their filters now persist to the URL, so a link to
    "the failed runs of this automation" reopens filtered. The run-history table
    also gains the `surface={false}` it was missing, fixing a panel-in-panel.
  - `useDebouncedValue` had been copied verbatim into six plugin packages, each
    with a comment noting no shared version existed. All six now import the one in
    `@checkstack/ui` and the copies are deleted.

- be74b01: Migrate the catalog and health-check filters onto the shared filter bar

  Completes the consolidation. Every faceted list surface now renders one control
  set over one state model.

  `@checkstack/ui` gains what those two surfaces genuinely needed:

  - `DataTableFacetControl` splits the PRESENTATIONAL half of a facet from its row
    accessor. The catalog's matching cannot be a `value(row): string` - a system
    belongs to several groups and carries several tags, its health lives in a
    separate status map, and the same three controls also narrow GROUPS, a
    different row type entirely. Such a surface can now use the shared bar and keep
    its own matching, instead of being shut out or supplying fake accessors.
  - `disabled` / `disabledReason` keep a control visibly present-but-unavailable
    (the catalog's health filter before a health source is installed). Preferred to
    dropping the control: present-but-disabled says the capability exists and what
    would unlock it. It also keeps the parameter declared, so a selection arriving
    on a shared link still constrains rather than silently widening the list.
  - A facet option may carry a `tone`, applied while that option is selected. This
    is reserved for a dimension that genuinely IS a status: the health-check run
    filter's green "Healthy" / red "Failing" is the product's vocabulary, and a
    shared control that could not express it would be a downgrade on the one
    surface where colour carries the most meaning. Tone never affects matching.

  Migrated:

  - **Catalog** - `CatalogBrowseToolbar` becomes a thin wrapper over the shared
    bar; the density toggle rides in its `children` slot, since it narrows nothing
    and as a facet would sit behind Clear, where "clear filters" would silently
    reset row height. One toolbar still drives the browse grid and all three manage
    tabs, and `GroupsTab`'s reorder arrows are still gated on the filtered state.
    Environments were filtered by an ad-hoc substring match in the page; they now
    go through the shared logic and match descriptions too.
  - **Health checks** - the list toolbar (a self-declared copy of the catalog's)
    and both hand-rolled pill groups are deleted. The run-history filters gain URL
    persistence, so a filtered run view is now shareable, and both pill groups gain
    the `aria-pressed` and labelled group they were missing.

  All existing URL parameters are preserved, guarded by tests, so links shared
  before the migration still reopen the same view - including the catalog's
  per-system "view health checks" link, whose server-side authorization path is
  deliberately kept as a control without a row accessor.

- be74b01: Add native facet filtering to DataTable, with URL-persisted state

  Search and "narrow by status/severity/type" had no home in `DataTable`, which
  owned only a free-text box whose query lived in internal state a page could not
  observe. So every surface that needed to know what was filtered - to gate a
  control, to render its own empty state, to put the view in a shareable link -
  abandoned the built-in search entirely and hand-rolled the lot. Across the repo
  that produced 18 surfaces rendering filter UI outside `DataTable` against 17
  using only its built-in search, with six different renderings of the same select
  and three different "show everything" sentinels.

  `DataTable` now accepts:

  - `facets` - declarative `{ id, label, options, value }` filters rendered beside
    the search box, ANDed with each other and with the search, with a Clear
    affordance and a `noResultsState` that fires on facet emptiness.
  - `filters` / `onFiltersChange` / `onClearFilters` - the state is controllable,
    so a page can observe it. Omit them and the table owns it internally.
  - `surface={false}` now also insets the filter bar with a separating rule, so a
    table nested full-bleed in a page's own Card no longer has its controls flush
    against the card's edges.

  New exports:

  - `useDataTableFilters` persists filter state to the URL, so a filtered view is
    shareable, survives a reload, and returns intact from a row's detail page. It
    exposes `active` (for gating controls a filtered view makes ambiguous) and a
    `debounced` variant for server-side query inputs, plus `paramPrefix` for two
    filtered tables on one page.
  - `DataTableFilterBar` renders the same controls for a list surface that is not
    a table, so a card grid filters identically to one.
  - `useDebouncedValue`, which had been copied verbatim into six plugin packages,
    each carrying a comment noting that no shared version existed.

  The announcements manage table is migrated onto it as the first consumer,
  dropping its local filter module in favour of facet declarations.

- be74b01: Make maintenance status colours agree across every surface

  Thanks to @stuajnht for reporting: a "Scheduled" maintenance was blue on the
  manage/list/detail pages, amber on the catalog system card, and grey on the
  status page block and the public maintenance detail page - three different
  colours for one status.

  The manage surfaces went through the canonical `presentMaintenanceStatus`
  mapping (blue `info` for scheduled, amber `warn` for in-progress); the other
  three hardcoded Tailwind classes and never consulted it. Two of them hardcoded
  the grey `unknown` tone for EVERY status, so they also painted an in-progress
  window grey, and rendered the raw enum ("in progress") instead of the shared
  label ("In Progress"). The catalog card hardcoded amber for every status, so a
  scheduled-only window looked identical to a live one.

  All three now derive tone and label from the canonical mapping:

  - **status-page-frontend** gains `maintenanceStatusTone` /
    `maintenanceStatusLabel`, replicated against the shared `pillToneStyles`
    tones - the same platform-layer arrangement `severityTone.ts` already uses,
    since status-page-frontend must not import the domain `maintenance-*`
    packages. The public maintenance block, the public detail page, and the
    system-level "Maintenance" status pill all read from it. A system under
    planned maintenance now reads blue (informational), not grey (inert/unknown).
  - **maintenance-frontend**'s system detail card takes the tone of whichever
    window leads: amber while one is in progress, else blue for scheduled.

  Separately, `StatusBadge` now draws from the shared status tokens
  (`--status-*`) instead of the generic `--success`/`--warning`/`--info`
  palette. Those palettes differ (e.g. `--info` 217 91% 60% vs `--status-info`
  214 90% 45%), so a system-state badge and a status pill of the same tone
  rendered two different blues (and two different ambers) for the same meaning.
  They now share one hue per tone across health, incident, SLO, maintenance,
  anomaly and dependency badges.

- be74b01: Consolidate eight status pills into one

  `StatusPill` moves into `@checkstack/ui`. It replaces six near-identical local
  components (announcements, incidents, maintenance, health checks, notifications,
  script packages) and three hand-rolled inline chips (the public status page's
  event card and event detail page, the announcements status widget). They
  differed only in whether they took `label` or `children`, whether they forwarded
  `className`, and whether they set `shrink-0` - they agreed on everything that
  mattered, which is why they collapse cleanly.

  The shared pill absorbs the variations rather than flattening them:

  - `tone="neutral"` for a state that deliberately carries no hue, read from its
    label alone. This was hand-rolled in three places after the "at most one
    coloured dimension per row" rule landed. It drops the dot, since with no hue
    to encode a grey dot adds nothing.
  - `size="sm"` for dense contexts - a public event card, a widget list - which
    previously meant inline `text-[11px]` chips.
  - `shrink-0` is now unconditional: a pill squashed by a greedy sibling is
    unreadable, and its text is the accessible encoding of the status.

  Domain plugins keep their thin wrappers (`HealthStatusPill`,
  `getIncidentSeverityBadge`, ...) because mapping a domain value to a tone and a
  label IS domain knowledge - only the chip moved.

  Also removes two related duplications found in the same sweep: the dependency
  plugin hand-wrote the pill's classes inline in a `getImpactBadge` switch
  duplicated across its alert banner and its editor (now one `ImpactBadge`
  component over the tone mapping its own logic module already owned), and its
  private tone table now sources the triad from the shared one.

  `status-page-frontend`'s local `StatusPill` is renamed `PublicStatusPill`: it is
  keyed by the public status enum and draws from that enum's own visual tokens, so
  it is a genuinely different component and the name now says so.

### Patch Changes

- be74b01: Fix info-severity announcements rendering in the neutral grey "unknown" hue

  An announcement with `info` severity mapped onto the grey `unknown` status
  tone, so its severity pill, its card accent stripe and the global announcement
  banner all rendered grey - reading as "inert/disabled" rather than
  "informational" - on the announcements manage page, the dashboard and the
  public status page widget.

  `info` severity now maps to the blue `info` tone that the design system already
  defines (`--status-info`) and that incidents and status pages already use.
  The announcement plugin's private copy of the tone table, which was missing the
  `info` entry entirely, is replaced by the shared `pillToneStyles` from
  `@checkstack/ui`, and the banner now derives its classes from the same
  severity-to-tone mapping as the pills instead of carrying its own switch, so the
  two can no longer drift.

  `pillToneStyles` gains `text`, `tint`, `border` and `tintHover` class sets per
  tone (additive - existing `pill` / `dot` / `accent` are unchanged) so banner-like
  surfaces can be tinted from the shared table.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

- be5c907: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `fast-xml-parser` 5.10.0 → 5.10.1 (GHSA-8r6m-32jq-jx6q)
  - `adm-zip` 0.5.10 → 0.6.0 (CVE-2026-39244)
  - `fast-uri` 3.1.3 → 3.1.4 (CVE-2026-16221)
  - `sharp` 0.34.5 → 0.35.0 (GHSA-f88m-g3jw-g9cj)

- be74b01: Move every table's filters into the table itself

  The earlier migration unified how filter controls are BUILT but left several
  rendering above their table as a detached bar, justified by the filtering
  running server-side. That justification was wrong: where the narrowing runs says
  nothing about where the control belongs, and a bar floating above a card reads
  as unrelated to the list under it.

  Now in the table's own bar:

  - **Incidents** and **maintenances** - the Status column declares `filterValue`,
    so the control sits with the column it filters. The selection still narrows
    the list query, which is what actually reduces the fetch; the column filter
    re-applying it over already-scoped rows is a harmless no-op.
  - **Automation run history** - same, with the status pills.
  - **Health-check list** - search, strategy and status move onto their columns.
    The assigned-system control has no row to read (selecting a system swaps the
    data source, which is what makes the catalog's per-system link work without
    health-check grants), so it rides in as a control-only facet.
  - **Health-check drawer** - the run-status control moves into the runs table.

  `DataTable`'s `facets` now accepts a control WITHOUT a row accessor, rendered but
  not applied. That is what lets a server-applied dimension stay in the table's bar
  instead of forcing a second bar onto the page.

  Fixes a trap the move exposed: with server-side filtering an empty `data` means
  either "none exist" or "none match", and three of these pages rendered their
  onboarding empty state either way - automation's run history replaced the whole
  table, taking the filter controls with it, so a filter matching nothing could not
  be cleared. Each now suppresses its `emptyState` while a filter is active and
  offers a "no matches, clear filters" state instead.

  Three surfaces deliberately keep an external bar, each narrowing more than one
  list: the catalog toolbar (a browse grid plus three manage tabs), the automation
  list (one table per accordion group), and the health-check drawer's source
  control (it scopes the charts as well as the runs). The history detail page's
  list is not a `DataTable` at all.

- be74b01: Stop incidents colouring both severity and status

  An incident row showed a coloured severity AND a coloured status, putting two
  competing colour scales on one line - a red "Investigating" beside an amber
  "Major" reads as a contradiction rather than as two independent facts. The
  lifecycle is now stated in words on a neutral pill, so severity alone carries
  the row's hue.

  This is what the PUBLIC status page has always done with the same incident
  (severity tinted, status on a muted chip), so the internal manage, detail,
  overview and system-history views now agree with what a customer sees.

  `presentIncidentStatus` no longer returns a tone at all. Nothing consumed it
  once the badge went neutral, and a returned-but-unused tone is exactly how the
  status gets re-coloured later.

  The rule this follows is now written down on the shared tone module: at most ONE
  coloured dimension per row. A domain with both an urgency (severity) and a
  lifecycle (status) gives hue to the urgency; a domain with only one gives it the
  hue - which is why maintenance, health checks, SLOs and gitops syncs keep their
  coloured status, having no severity to compete with.

- Updated dependencies [be74b01]
  - @checkstack/frontend-api@0.17.0

## 1.29.0

### Minor Changes

- 6c8b36b: Catalog manage tabs: per-row owner badge, de-bloated membership chips, and a
  reusable batched ownership lookup.

  - New batched auth primitive `listObjectRelationsBulk({ objectType, objectIds })`
    resolves the owning team(s) and privacy for MANY resources of one type in a
    single query (mirrors the per-object `listObjectRelations`). Backed by a new
    `RelationTupleStore.listObjectRelationsBulk`. This is the table-friendly
    counterpart any plugin can use to render an owner indicator per row without an
    N+1.
  - New `@checkstack/auth-frontend` helpers built on it: `useResourcesManagedBy`
    (batched hook, gated on `auth.teams.read`) and the compact `ResourceOwnerBadge`
    presentational pill. The catalog Groups and Environments manage tabs now show a
    per-row "owned by <team>" badge and a one-line note that these are shared,
    globally-visible objects only the owning team can rename/delete.
  - Membership chips on the Systems / Groups / Environments manage tabs collapse to
    a single count pill ("N systems") whose popover holds the members plus a
    name-sorted, searchable add list, instead of wrapping a full chip wall that
    made rows tall. Attaching/detaching a system to a group/environment is offered
    and enabled only for systems the caller can manage (matching the backend, which
    authorizes membership per `catalog.system` manage).
  - Groups and Environments manage rows gain the same per-row "Scope to team"
    quick action Systems already had, so an owner can grant a team Manage/Read on a
    group or environment straight from the table. The action is a reusable
    `ScopeToTeamAction` (any team-scoped resource type) exported from
    `@checkstack/auth-frontend`; `ScopeSystemToTeamAction` is now a thin adapter
    over it. It self-gates on `auth.teams.manage` and defers mounting its dialog
    until first use.
  - The Groups and Environments manage tabs gain row selection and a bulk-action
    bar, matching Systems: select the rows you manage, then bulk **Scope to team**
    (grant a team on many at once), bulk **Add system** (attach one system to every
    selected group/environment), or bulk **Delete**. Rows you cannot manage render
    a disabled checkbox and are excluded from "select all". The bulk scope button
    is a reusable `BulkScopeToTeamAction` exported from `@checkstack/auth-frontend`
    (the multi-select counterpart of `ScopeToTeamAction`); the systems bulk filler
    is now a thin adapter over it. Attaching a system to many environments is a
    single desired-set write, so the writes cannot race.
  - Consistency polish across the three manage tabs: all row **Edit** actions now
    use the same pencil icon (Systems previously used a different one); **Groups**
    now edit through the same dialog editor as Systems and Environments (with a
    per-row Edit action) instead of an inline name field that had no matching Edit
    button; and the Systems **Health** column keeps its state badges on one row
    (side by side) instead of wrapping a second badge onto its own line.
  - `@checkstack/ui` `DataTable` gains a per-column `truncate` option: the column
    absorbs the table's spare width and ellipsizes overflowing free-text (a long
    name/description) instead of letting one long value force the whole table to
    scroll horizontally. Cell content is vertically centered by default.

- 6c8b36b: The Logs, Metrics, and Traces cards on the system overview page now match the
  other cards. They had drifted to a flat `bg-card` background with a
  hairline-only shadow, so they rendered visibly flatter than their siblings
  (health, dependency, SLO, incident, anomaly, maintenance), which all use the
  detail-page gradient plus a soft two-layer elevation shadow.

  The shared card surface is now a single primitive - `DetailCard` (and the
  `detailCardSurface` / `detailCardSurfaceFlat` class constants) in
  `@checkstack/ui` - instead of a className that was copy-pasted (and could
  diverge) in every system-overview card. All of those cards now render from the
  one primitive, so they cannot drift apart again. A new `error`-level ESLint
  rule `checkstack/no-inline-detail-card-chrome` fails the build if a card in that
  family re-declares the surface inline instead of using `DetailCard`.

- 6c8b36b: Smooth out loading states so surfaces no longer flash a wrong resolved state or
  pop content in one piece at a time.

  - **Dashboard no longer flashes "all systems healthy".** The overview aggregates
    per-system signals from many plugins (health, incidents, SLOs, anomalies,
    dependencies, log/metric/trace streams), each reporting asynchronously - so
    before any had loaded, an empty problem list briefly read as an all-clear.
    `SystemSignalsSlot` gains an additive `onLoadingChange` report; every source
    filler reports its load state, and the dashboard holds its existing skeleton
    until all mounted sources have settled (bounded by a grace period so a
    non-reporting source cannot hang it).
  - **System detail overview cards reveal together.** Each `SystemDetailsSlot` card
    self-loads and several self-hide when empty, so they popped in one after
    another. The slot gains an additive `onLoadingChange`; each card reports, and
    the detail page keeps the cards mounted but behind a skeleton set until all
    have settled, then reveals them at once - no stagger, no layout shift, and
    cards with no content simply never appear.
  - **Catalog manage "Health" column no longer pops in.** `CatalogBrowseHealthSlot`
    gains an additive `onLoading` report (sourced from the health filler's bulk
    fetch); the manage Systems tab shows a per-row placeholder until the health
    data settles, so the status badges swap in instead of appearing onto an empty
    cell. The same tab also keeps its state badges on one row (side by side)
    instead of wrapping.
  - The system detail **Dependencies** and **Logs / Metrics / Traces** cards are now
    collapsed by default: each shows a compact "<title> N" summary and expands its
    detail on click, so the overview column stays short. They render through a new
    shared `CollapsibleDetailCard` (`@checkstack/ui`) that single-sources the header
    layout (icon + title + count + rotating chevron) so every collapsible overview
    card is vertically centred and behaves identically - the earlier per-card header
    markup had drifted and left the Logs/Metrics/Traces titles off-centre when
    collapsed.
  - Moved the system detail **SLO card** from the full-width alert strip into the
    left (monitoring) column, so it sits at the same width as the dependencies and
    health cards; only maintenances and incidents stay full width. It now joins the
    coordinated card reveal above.
  - Removed a dead, unreferenced duplicate dashboard component
    (`dashboard-frontend/src/Dashboard.tsx`); the live overview is
    `DashboardSystemHealthSection`.

  All slot-contract additions are optional/additive - existing fillers and
  consumers keep working unchanged.

- 6c8b36b: Edit forms stay stable while you are typing. Previously, editing a system's
  description (and many other edit dialogs/settings pages) would reset the field
  mid-edit whenever a webhook update or realtime signal refetched the underlying
  query: the form re-seeded its local state from the fresh query result on every
  refetch. Forms now seed their local state ONCE - on the dialog's open
  transition, or once per record via a stable key - and ignore background
  refetches while you are editing.

  New shared primitive `useSeedFormOnOpen(open, onInit)` in `@checkstack/ui`
  (alongside the existing `useInitOnceForKey`) seeds a dialog form once per
  open transition, StrictMode-safe. Fixed surfaces include the catalog
  system/environment/group editors, the healthcheck platform-defaults dialog,
  the SLO / gitops-provider / telemetry-source / satellite / announcement /
  role edit dialogs, and the cache / queue / notification / secrets / anomaly /
  profile / strategies settings pages (query-seeded pages also drop their loader
  cache via `gcTime: 0` so a warm cache cannot race the one-shot seed).

- 6c8b36b: Speed up the catalog manage Systems tab and unify its per-row actions.

  - The per-row `SystemHealthCheckAssignment` no longer runs two allocation-heavy
    access hooks (`useCanAccessType` + `useResourceAccess`) plus a counts query
    PER ROW - profiling showed this as the dominant, GC-bound cost of opening the
    Systems tab. A new `CatalogSystemHealthCheckDataProvider`, folded around the
    catalog tree via `CatalogBrowseDataBoundarySlot`, resolves the gate + counts
    once for the whole visible list; the row action reads them from context (the
    heavy standalone path is only rendered on surfaces without the provider, e.g.
    the system detail page).
  - The per-row `SystemAnomalyBadge` no longer instantiates two live query
    observers (and scans up to 500-element arrays) per row. A new
    `AnomalyBadgeDataProvider`, folded around the catalog browse/manage tree via
    `CatalogBrowseDataBoundarySlot`, fetches the active + suspicious anomaly sets
    once and exposes an O(1) per-system lookup - matching the SLO / incident /
    health / dependency badges. Without the provider the badge falls back to its
    own (deduped) queries, so the system detail page is unchanged.
  - `ScopeSystemToTeamAction` and `SystemHealthCheckAssignment` now render through
    the shared `RowAction`, so a system row's action cluster looks uniform.
    `ScopeSystemToTeamAction` additionally defers mounting its Radix dialog until
    first use, so a table of rows no longer mounts an idle dialog per row.
  - `@checkstack/ui` `RowAction` gains an optional `badge` (e.g. an assigned-count
    indicator) rendered next to the icon, so a count action stays a normal
    `RowAction` instead of a bespoke button.

- 6c8b36b: Introduce tracestream: distributed-tracing streams with OTLP ingestion,
  tail-based sampling, trace search and waterfalls.

  - `tracestream-common`: team-scoped stream contract (mirrors the reviewed
    log/metric stream RLAC modes), fully-defaulted stream config (retention
    tiers, sampling policy, caps, rate limits), `cktr_` source-token format,
    trace/span/summary DTOs, browser-safe OTLP + native span decoding
    (hostile-input hardened), realtime signals.
  - `tracestream-backend`: port-based storage (spans, tri-state trace summaries,
    per-operation minute/hourly buckets with t-digest p95, service/operation
    catalog with caps), tail-based sampling jobs (keep all error traces, slow
    traces over the configured threshold, and a deterministic baseline sample;
    hot sweep, rollup, cleanup, silence detection), OTLP/HTTP + native ingest
    endpoints with per-stream tokens, buffering and caps, the full query API
    (keyset trace search, waterfall reads, RED buckets, overview, cross-stream
    `findTraceById`), and the TRACES sink for the telemetry platform (trace
    streams are now bindable telemetry source targets).
  - `tracestream-frontend`: stream list + detail (Overview / Traces / Services /
    Settings), trace search with keyset paging, trace waterfall view with span
    detail panel, sampling policy editor with plain-language copy, tokens +
    ship-instructions (OTel SDK env vars, Collector YAML, native JSON), and the
    telemetry Sources embed.
  - `ui`: new `TraceWaterfall` chart component (virtualized hierarchical span
    waterfall with service color lanes, collapse/expand and error highlighting)
    with Storybook story.

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/frontend-api@0.16.1
  - @checkstack/common@0.23.0
  - @checkstack/template-engine@0.4.12

## 1.28.2

### Patch Changes

- 56af572: Fix chart stretching and loading layout shift in the log-stream and
  metric-stream chart surfaces.

  - `TimeSeriesChart` now measures its container and projects the geometry at
    1 viewBox unit = 1 CSS px (re-measured on resize) instead of stretching a
    fixed 720-unit viewBox with `preserveAspectRatio="none"`, so y-axis tick
    labels and line weights render undistorted at every width. The SVG is only
    rendered once the real width is known, while the fixed-height wrapper
    reserves the space - no layout shift and no wrongly-scaled first paint.
  - The log explorer's "Pattern occurrences" chart keeps the last built chart on
    screen during refetches (`placeholderData`), quantizes its fallback
    "last 24h" window to the minute so re-renders no longer churn the query key
    (previously every parent re-render - a keystroke, expanding a log row -
    minted a new `Date`, triggering a refetch and a skeleton flash), and is
    memoized so unrelated explorer state changes skip the chart subtree
    entirely.
  - The pattern-occurrences and metric-explorer charts now use the shared 192px
    `chart` footprint, matching their skeleton and empty states so swapping
    between loading / empty / chart never shifts the layout.

- 56af572: Fix two Safari-only animation glitches on the `Tabs` buttons.

  - Hovering no longer animates the icon later than the label: the icon span
    transitioned `all`, so it re-transitioned the color it inherits from the
    (already transitioning) button - a compounding lag most visible in Safari.
    It now transitions only `transform` (the active scale), so its color moves
    in lockstep with the label.
  - The "flash highlight border" now appears only when a tab is actually
    activated (click completed or keyboard-selected), not already on mouse-down.
    Safari applies its focus ring on press; mouse-driven focus is now suppressed
    (keyboard focus rings are unaffected, and the clicked tab is re-focused on
    click so arrow-key navigation continues from it), replaced by a deliberate
    short-lived ring on the activated tab. Also disables the WebKit tap
    highlight on the buttons.
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.16.0
  - @checkstack/template-engine@0.4.11

## 1.28.1

### Patch Changes

- 6540703: Fix the log-stream pattern-metric collector's VariableIndex picker, which
  stayed at "No options available" even after a pattern with `<*>` variables was
  selected. Two defects combined:

  - The `variableIndex` config field did not declare
    `x-depends-on: ["patternId"]`, so the editor fetched the variable options
    exactly once at mount (before a pattern was chosen) and never re-fetched.
    The schema now declares the dependency, and the picker reloads whenever the
    sibling pattern selection changes.
  - `DynamicOptionsField` assumed resolver-backed fields hold string values.
    `variableIndex` is the first `number`/`integer` field with an
    `x-options-resolver`, and picking an option would have stored the string
    `"0"` (rejected by the backend's `z.number().int()`), while a stored numeric
    `0` never matched its option and rendered as unselected. The field now
    receives the schema value type from `FormField` and coerces in both
    directions: picked options emit real numbers, and stored numbers are
    stringified for option matching.

  Regression tests cover the number/string round-trip, the sibling-driven
  refetch, and the schema annotation.

## 1.28.0

### Minor Changes

- 4568dcc: DynamicForm now passes row-scoped form values to `x-options-resolver` fields
  inside array-of-object items, so an item field's dynamic options can depend on
  its own row's sibling fields (in addition to the whole-form values). Previously
  a resolver inside an array item only ever saw the top-level form values, so a
  `{ key, value }` filter row could not resolve its `value` options from that
  row's own `key`.

  The row's own fields are merged OVER the whole-form values (a row field shadows
  a same-named top-level field), and the `x-depends-on` refetch tracking reads the
  same merged object, so a `value` field declaring `x-depends-on: ["metricName",
"key"]` refetches when its row's `key` changes. Backward compatible: existing
  top-level resolver reads are unchanged; only array-item resolvers gain the extra
  row scope. Exposed as the pure helper `scopeArrayItemFormValues` (unit-tested)
  with a new `ArrayOfDynamicObjects` Storybook story demonstrating the pattern.

- a74fa01: Opaque card surfaces and a heading opt-out for dialog-hosted editors:

  - `TeamAccessEditor`'s compact container now carries its own `bg-card`
    background. It was a bordered box with no background - fine inside the old
    opaque dialog, but transparent when mounted on a page with a decorative
    backdrop (the detail pages' grid bled through the content). Card-like
    containers must always declare their own opaque background.
  - `LinksEditor` gains an optional `hideTitle` prop so hosts whose own title
    already names the surface (e.g. a "Manage links" dialog) can suppress the
    built-in heading; the description still renders. Default behavior is
    unchanged.

- d00e099: Make a catalog System's free-form `metadata` (custom fields) genuinely usable
  end to end, mirroring how Environment custom fields already work. Previously a
  System's `metadata` column was writable but nothing consumed it - it did not
  surface in templating, could not be set via GitOps, and had no UI editor, so
  models (and users) had no way to understand what it was for.

  Now a system's custom fields are surfaced everywhere an environment's already
  are:

  - **Config templating**: a system's fields render as
    `{{ system.metadata.<key> }}` in templatable health-check config (e.g. an
    HTTP URL). They are namespaced under `.metadata` so a field named `id`/`name`
    can never shadow the structural `{{ system.id }}` / `{{ system.name }}`.
  - **Satellites**: the fields ride the satellite assignment
    (`SatelliteAssignment.systemMetadata`) so satellite runs template
    `{{ system.metadata.<key> }}` identically to local runs.
  - **UI**: the System editor gains a free-form key/value custom-fields editor
    (extracted into a shared `CustomFieldsEditor` used by both the System and
    Environment editors).
  - **GitOps**: the `System` kind accepts optional `spec.fields`, replaced on
    every reconcile (same shape as the `Environment` kind).
  - **Script collectors**: inline TS collectors read `context.system.metadata`
    (SDK editor types updated), and shell collectors get one
    `CHECKSTACK_SYSTEM_<FIELD>` env var per field, mirroring
    `CHECKSTACK_ENV_<FIELD>`. A field that normalizes to a reserved name
    (`CHECKSTACK_SYSTEM_ID`/`_NAME`) is now skipped with a warning rather than
    clobbering the built-in; the same reserved-name guard was added to the
    environment shell-env builder (previously a custom field named `id`/`name`
    could shadow the structural var).
  - **Editor autocomplete/preview**: the health-check editor offers
    `{{ system.metadata.<key> }}` completions and previews their values when a
    concrete system is in context.

  The AI assistant is corrected on two fronts:

  - The catalog create/update-system (and create-environment) tool schemas now
    `.describe()` their `metadata` field, so a model knows it is free-form custom
    fields that surface in templating - not a tagging/labeling mechanism - and
    should only set keys the user explicitly asks for.
  - A new "Acting on requests" chat system-prompt rule tells the assistant to
    perform a requested change via its tool instead of deflecting to a manual
    GitOps/UI how-to, and to name the missing permission when a tool is genuinely
    unavailable. (This entry also covers the regenerated docs index reflecting the
    updated GitOps/templating docs.)

  State & scale: a system's metadata continues to live solely in the
  `catalog.systems.metadata` Postgres column and is read via the existing
  `getSystem` RPC, so every pod reads the same value. The satellite assignment
  carries a per-dispatch snapshot for the duration of that run (ephemeral,
  re-read on the next dispatch), not a second source of truth. No new table or
  migration.

### Patch Changes

- 4568dcc: Fix the chart-card toolbar clipping its controls off the right edge. `ChartCard`
  rendered its `actions` slot in a non-wrapping, `shrink-0` header row inside an
  `overflow-hidden` card, so a wide actions cluster (notably a `DateRangeFilter` in
  "Custom" mode, which reveals two datetime pickers) ran past the clipped edge -
  the end datetime picker was unreachable and the card title was squeezed to
  nothing.

  - `ChartCard`: the header now wraps (`flex-wrap` + `min-w-0` on the actions
    wrapper), so a wide actions cluster drops onto its own line instead of
    overflowing. This also fixes the log-stream overview's "Severity over time"
    card, which uses the same pattern.
  - Metric stream overview (`MetricQuickChart`): the search + metric-select
    controls are grouped as one wrapping unit and the time-range filter as another,
    so the toolbar wraps into tidy groups and both custom datetime pickers stay
    reachable at every viewport (they stack vertically on mobile).

- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
  - @checkstack/frontend-api@0.16.0
  - @checkstack/common@0.22.0
  - @checkstack/template-engine@0.4.11

## 1.27.0

### Minor Changes

- 5e704cd: fix(frontend): de-clutter the navbar and move Help into the user menu

  The navbar carried six tap targets (hamburger, logo, search, help, avatar +
  chevron, bell) in a bar barely wide enough for four on mobile, and the `?` icon
  sat in the right-hand rail as a peer of the notification bell and the avatar
  despite being neither a stateful indicator nor an identity control.

  - **Help moves into the user menu**, at both breakpoints, contributed by
    `tips-frontend` to `UserMenuItemsBottomSlot`. Its Documentation link is
    dropped rather than reproduced: the sidebar's Documentation group already
    renders a `Docs` external link on both the desktop rail and the mobile drawer.
    What remains ("Show tips again" plus the lightbulb/tooltip legend) are tips
    concepts that `tips-frontend` already owns, so the shell no longer needs a
    `HelpMenu` component at all - it is deleted, along with `core/frontend`'s now
    unused dependency on `@checkstack/tips-frontend`.
  - **The search trigger** is hidden below `md`; the mobile drawer already has a
    "Search..." entry that opens the same palette. It is hidden with CSS rather
    than unmounted, because `NavbarSearch` owns the palette's open state and the
    ⌘K listener that `openSearchPalette()` re-dispatches into.
  - **The user-menu chevron** and name label are dropped below `md`, and the
    trigger's horizontal padding tightens so the tap target is centred on the bare
    avatar rather than an off-centre pill.

  The mobile navbar is now hamburger, logo, avatar, bell.

  Two defects found on the way:

  - `UserMenu`'s trigger had **no accessible name**. The avatar is decorative and
    the name label is hidden on small screens, so the button was announced as just
    "button". It now carries an `aria-label`.
  - User-menu contributions were ordered by plugin load order, because the slot
    declared no metadata type and `ExtensionSlot` sorts on an optional `priority`.
    Every contributor now declares one, so the menu renders Help, appearance
    toggles, About, Logout deterministically, with Logout pinned last.

  The two user-menu slots are also collapsed into one. `UserMenuItemsSlot` had not
  been rendered by anything since navigation moved to the sidebar - its render site
  was removed and the definition left behind - so every real contribution went to
  `UserMenuItemsBottomSlot`, and a "bottom" section existed with no top section
  above it. The docs additionally described a `group`-based system for the top slot
  (canonical `Workspace` / `Reliability` / `Configuration` headers, alphabetized
  custom groups) that was never implemented: nothing read `metadata.group`. The
  surviving slot is `UserMenuItemsSlot`, ordering is expressed with `priority`, and
  the fictional grouping is gone from the docs.

  BREAKING CHANGE: `useIsMobile()` now matches `(max-width: 767px)` instead of
  `(max-width: 640px)`. It must agree with the app shell's layout breakpoint - the
  hamburger is `md:hidden` and the sidebar rail is `hidden md:flex`, so "the shell
  is in its mobile layout" means below `md`. Previously the 641-767px range
  rendered the mobile hamburger while `useIsMobile()` still reported `false`, so
  the user and notification menus opened as desktop popovers inside a mobile
  layout. Consumers outside the shell (`HealthCheckHistoryDetailPage`,
  `SloTrendChart`) now switch to their mobile presentation 128px earlier.

  BREAKING CHANGE: `UserMenuItemsBottomSlot` is removed. Contribute to
  `UserMenuItemsSlot` instead - it is now the menu's only item slot and is actually
  rendered. `UserMenuItemsMetadata` loses its never-implemented `group` key and
  gains `priority?: number`, which orders items ascending (lower first). A
  contribution registered through the type-strict `createSlotExtension` helper must
  now pass a `metadata` object; plain-object `extensions` entries may omit it and
  default to priority 0.

### Patch Changes

- Updated dependencies [5e704cd]
  - @checkstack/frontend-api@0.15.0

## 1.26.1

### Patch Changes

- bd41130: fix(ui): stop the Alert icon from being squished by long body text

  When an icon is passed as a direct child of `<Alert>` (the raw-icon usage, as
  opposed to wrapping it in `<AlertIcon>`), the alert's flex row had no
  `shrink-0` on the icon, so a long multi-line body compressed the icon
  horizontally into a thin sliver. Added `[&>svg]:shrink-0` to the Alert's inner
  container so any direct `<svg>` child keeps its intrinsic size. This fixes every
  raw-icon alert at once (e.g. the in-memory cache/queue warnings) without
  touching each call site; icons wrapped in `AlertIcon` were already `shrink-0`
  and are unaffected.

- Updated dependencies [b80160a]
  - @checkstack/frontend-api@0.14.2

## 1.26.0

### Minor Changes

- 43e4484: Extend `{{ … }}` environment templating across every built-in health-check type
  and add editor UX for it, so one check config can cover N environments (mirrors
  the existing HTTP `url` pattern).

  Templatable connection/target fields now marked `x-templatable`:

  - TLS: `host`, `servername`; TCP: `host`; Ping: `host`; gRPC: `host`, `service`.
  - MySQL / Postgres: `host`, `database`, `user`, `query`.
  - SSH: `host`, `username`, `command`; Redis: `host`, `args`; RCON: `host`,
    `command`.
  - DNS: `hostname`, `nameserver`; Jenkins: `url` (`baseUrl`), `jobName`;
    Container: `endpoint`, `container`.
  - SNMP: `host` (strategy), `oid` (collector).
  - Script (shell): `cwd` (working directory).

  This closes the last gaps so the coverage is now truly every built-in
  health-check type. The Script collectors' `script` bodies are deliberately NOT
  templatable: rendering `{{ … }}` into shell/TypeScript source would splice env
  values into executed code. Per-environment data reaches those scripts safely via
  the reserved `CHECKSTACK_ENV_*` shell vars (shell collector) and
  `globalThis.context.environment` (inline collector) instead.

  Because templating strips `{{ }}` and renders an undefined variable to an empty
  string, every REQUIRED templatable field now has a post-render config-error
  guard so an empty/invalid render is treated as a transport failure instead of a
  silent "healthy" empty probe. Strategy connection fields (host, database, user,
  endpoint, container, Jenkins base URL, SNMP host) throw from `createClient`;
  collector target fields (query, command, hostname, jobName, SNMP oid) return a
  `CollectorResult` with an `error`. Jenkins `baseUrl` moves its `.url()` validation to post-render.
  Secret fields (passwords/tokens/keys) are never templatable; optional fields
  (SNI `servername`, gRPC `service`, DNS `nameserver`, Redis `args`, Script `cwd`)
  are templatable but not non-empty-guarded, since an empty render is a legitimate
  "unset". SSRF/egress guards continue to run on the rendered host (rendering
  happens before `createClient`).

  Editor UX (`@checkstack/ui` + `@checkstack/healthcheck-frontend`):

  - The environment "Preview as" picker + live preview line now also apply to the
    strategy (connection) form, not just collector forms, so host/port templates
    preview too.
  - A single-line templatable field shows a small "Templating" badge next to its
    label and, when a completion provider is supplied, renders a
    `TemplateValueInput` with `{{ … }}` autocomplete. The health-check editor
    seeds the provider with the fixed `environment.* / check.* / system.*`
    namespace (`createReferenceCompletionProvider`, new `@checkstack/ui` export),
    and `DynamicForm` gains a `templatableFieldsOnly` prop so only `x-templatable`
    fields become template inputs (automation keeps templating every string field).

  BREAKING CHANGE: none. Existing non-templatable configs and stored values are
  unaffected; only fields explicitly marked `x-templatable` change behavior.

  The `@checkstack/ai-backend` bump reflects the regenerated docs index for the
  updated health-check collector and config-schema templating documentation.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

- 43e4484: Incidents and maintenance: richer, safer update timelines.

  - **Markdown updates and descriptions.** Update messages and descriptions now
    render sanitized Markdown (bold, links, lists) everywhere they appear -
    detail pages, editors, the shared status-update timeline, and the public
    status page (which stays sanitized via `rehype-sanitize`). An "Markdown
    supported" hint is shown under the update composer.
  - **Edit and delete published updates.** New `editUpdate` / `deleteUpdate`
    procedures let a manager correct or remove an update in place; edited updates
    are marked "edited". Editing the `statusChange` of the latest update
    re-derives the incident/maintenance status. Deletion is irreversible and, on
    the AI path, always routes through propose/apply. Both procedures are
    object-scoped on the owning incident/maintenance (`idParam`), so team-scoped
    managers can use them without a global rule.
  - **Edit the published time of an update.** `editUpdate` now accepts an optional
    `createdAt`, and the update editor exposes a date/time picker (the same
    `DateTimePicker` used for maintenance windows) when editing an existing update.
    Re-timing an update re-orders the timeline and re-derives the incident/
    maintenance status (the header still follows the latest status-bearing
    update), so moving an update never leaves the header and timeline diverged.
  - **Per-update edit history (GitHub-style "history of edits").** Each in-place
    edit now archives the prior version of the update into a new durable
    `edit_history` `jsonb` column (a snapshot of message, status, visibility, and
    the published time it carried, plus when it was superseded). The shared status
    timeline turns the "edited" marker into an "edited (N)" disclosure that
    expands to show those prior versions. History is **manager-facing only**: the
    read path attaches `editHistory` solely for the manager audience and strips it
    for public / logged-in readers, so a version that was `internal` before being
    made `public` can never leak its prior internal content. A no-op edit
    (nothing actually changed) neither archives a snapshot nor marks the update
    "edited". Adds a forward-only, additive migration to each backend
    (`edit_history jsonb NOT NULL DEFAULT '[]'`, backfilling existing rows).
    We framed this as "either a delayed publish with undo OR a history of
    edits"; edit history satisfies the ask, so undo-send / delayed-publish is
    intentionally **deferred** (it would need a queue-delay + pending state and is
    redundant with history).
  - **Status updates are now editable from the editor dialog too, via one shared
    implementation.** The status-updates surface (add / edit / delete an update,
    including its published time and edit history) is extracted into a single
    `IncidentUpdatesSection` / `MaintenanceUpdatesSection` used by BOTH the detail
    page and the create/edit editor dialog, so the two surfaces can no longer
    drift. Previously the editor dialog showed a read-only timeline with no way to
    edit an existing update.
  - **Editable hotlinks.** Added-links can now be edited in place (label, URL, and
    visibility where applicable) instead of only added/removed. The shared
    `LinksEditor` gains an inline edit affordance, backed by a new `updateLink`
    procedure on incidents and maintenances and `updateSystemLink` on catalog
    systems (so system links are editable too). Each is object-scoped on its
    parent (`incidentId` / `maintenanceId` / `systemId`) with the same anti-spoof
    WHERE-clause scoping as the remove path, so a link id cannot be paired with a
    foreign parent the caller happens to manage. No migration is needed (the
    columns already exist).
  - **Per-update / per-link visibility.** A new shared visibility level
    (`public` / `logged_in` / `internal`) can be set on both updates and hotlinks
    via the same three-way visibility select in the editor (the update composer
    previously exposed only a binary public/internal toggle, so `logged_in` was
    unreachable for updates even though the backend already accepted and filtered
    it). Filtering is enforced SERVER-SIDE on every read path: anonymous callers
    and the public status-page projection see only `public`; authenticated
    non-managers additionally see `logged_in`; managers see everything. Updates
    still default to `public`, and `internal` updates never broadcast a
    notification. Adds a forward-only migration to each backend (new visibility
    enum + column, plus a nullable `edited_at` on updates).
  - **"Keep Current" shows the current status**, e.g. "Keep Current
    (Investigating)".
  - **Status colors.** Adds a blue `--status-info` token and a shared
    `StatusPillTone` / `pillToneStyles` in `@checkstack/ui`; incident "monitoring"
    and maintenance "scheduled" now read as informational (blue) instead of grey.
    The incident severity ramp is now blue(minor) -> amber(major) -> red(critical):
    a minor incident uses the blue `info` hue instead of grey, with no minor/major
    amber collision. This corrected ramp now also applies on the public status
    page (active-incident cards, severity pills, and the incident detail page) and
    in the system-detail active-incidents panel, which both previously still
    rendered `minor` grey.
  - **Logged-out overview.** Incidents and maintenance now expose a public,
    read-gated overview page and sidebar entry (the manage-gated config page is
    renamed "Manage ..."), so anonymous visitors who hold the default read rule
    can browse them.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

### Patch Changes

- Updated dependencies [43e4484]
  - @checkstack/frontend-api@0.14.1

## 1.25.1

### Patch Changes

- f93ee7a: Derive frontend authorization gates from the RPC contract instead of hand-picking
  a hook per call site. The backend contract already declares, per procedure, both
  the access rule (`access`) and how it is instance-scoped (`instanceAccess`); the
  frontend gate was a hand re-encoding of that, which is how the "global-only
  team-grant" drift shipped (nothing enforced that the hook a page chose matched
  the mode the contract declared).

  New `resolveProcedureGate` (`@checkstack/common`) reads a contract procedure's
  metadata and returns the single gate the backend will enforce - classifying
  `global` / `idParam` / `create` / `typeScoped` / post-filtered `open`, deriving
  the object type from the rule and resolving the resource id from the input via
  the contract's declared path. `parentScope` is normalized into an `idParam`/`open`
  gate on a reconstructed parent rule + the parent type (the parent grant string the
  backend checks is exactly `${resourceType}.${action}`, so no contract change was
  needed). New `accessApi.useProcedureAccess(procedure, input)`
  (`@checkstack/frontend-api` / `@checkstack/auth-frontend`) dispatches on the
  derived gate; a call site can no longer gate on the wrong thing.

  Fix a latent `create.parent` gap: the create gate's global-RBAC path only checked
  the procedure's own manage rule, so a user with GLOBAL manage on the PARENT type
  (e.g. a global system manager creating an incident/maintenance/SLO "for" a system,
  which the backend authorizes via the parent gate) was not offered the create
  affordance. The derived create gate now also ORs global manage on the parent type.

  Migrate every `useCanCreate` create-button gate (catalog systems, health checks,
  incidents, maintenance, SLOs, automations, status pages) to `useProcedureAccess`
  on the owning create procedure, which also delivers the `create.parent` fix to
  each, then remove `useCanCreate` from the `AccessApi`.

  BREAKING CHANGES: `accessApi.useCanCreate(...)` is removed from
  `@checkstack/frontend-api`. Replace it with
  `accessApi.useProcedureAccess(SomeApi.contract.createX)` - the create procedure's
  `instanceAccess.create` supplies the object type and parent gate, so no more
  hand-passed `objectType` / `parentType`. The remaining hooks (`useAccess`,
  `useCanAccessType`, `useResourceAccess`, `useRouteAccess`, `useIsAuthenticated`)
  are unchanged: they gate surfaces/rows/routes that are not tied to a single
  procedure. No gate became more restrictive; the create fix makes global
  parent-managers correctly see create controls they were wrongly denied.

  Patch-level adaptations to the `AccessApi` interface change (no behavior change of
  their own): the host app's fallback `AccessApi` stubs (`@checkstack/frontend`) and
  Storybook's mock (`@checkstack/ui`) drop `useCanCreate` and add the new
  `useProcedureAccess` / `useSurfaceAccess` members so they match the interface, and
  a `@checkstack/catalog-common` doc comment now names `useProcedureAccess` instead
  of the removed hook.

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.14.0
  - @checkstack/template-engine@0.4.11

## 1.25.0

### Minor Changes

- b218e3e: Add a shared `DataTable` component: column-driven click-to-sort headers, an
  optional global search box, per-row presentation/behaviour via `getRowProps`
  (including full keyboard/ARIA passthrough for interactive rows), a
  `renderMobileCard` branch for narrow viewports, and an opaque `bg-card`
  surface by default so tables stay readable over any page background. Powered
  by `@tanstack/react-table` (new dependency) behind a fully-typed house API;
  sorting is locale-aware/numeric with nullish values sorted last. Includes a
  Storybook story and unit-tested sort/filter helpers.

  Also add `RowActions` + `RowAction` - the one canonical style for a table row's
  action buttons (a subtle, compact ghost icon button; `tone="destructive"` tints
  it without a loud filled background), so actions look identical across every
  data table.

  BREAKING CHANGES: the `ResponsiveTable` and `MobileCardList` primitives are
  removed - their dual-layout role is now internal to `DataTable`. Migrate table
  call sites to `DataTable` (`renderMobileCard` replaces the paired
  `MobileCardList`). For non-table responsive lists, use plain
  `hidden sm:block` / `sm:hidden` wrappers.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback
  (sortable, searchable list tables) that shaped this release.

## 1.24.0

### Minor Changes

- c55d7c6: Unify the healthcheck chart system on the `@checkstack/ui` SVG kit and
  redesign the HealthCheck drawer.

  - `@checkstack/ui` gains six chart primitives (each with a Storybook story):
    `StackedTimeline` (stacked status counts per bucket on the colorblind-safe
    status triad), `ChartTooltip` + `useBandHover` (the one shared chart
    tooltip and its cursor hit-testing), `ChartCard` / `chartCardChromeClass`
    (the premium gradient card chrome, flat on low-power devices), `StatTile`
    (number-led metric tile with delta chip, sparkline/ribbon footer, and
    click-to-expand disclosure), `DistributionBar` (stacked horizontal
    distribution + legend, replaces pies), and `CategoryRibbon` (categorical
    history ribbon). `TimeSeriesChart` gains a hover tooltip with a crosshair
    marker.
  - `@checkstack/common` adds four optional chart metadata keys to
    `BaseHealthResultMeta`: `x-chart-priority` (tile sort weight, lower first,
    default 100), `x-chart-good-direction` (`"up" | "down"`, which direction
    of change is an improvement; consumers fall back to
    `x-anomaly-direction`), and `x-chart-true-label` / `x-chart-false-label`
    (prose for a boolean field's values wherever they surface in text, e.g. a
    dominance chip reading "Usually successful (98%)" instead of "Usually
    true"). Built-in collector backends annotate their headline metrics and
    boolean fields accordingly (purely additive metadata).
  - `@checkstack/healthcheck-frontend` rebuilds the drawer: a hero status
    banner (status pill, healthy %, avg latency, interval, last run with the
    exact datetime on hover, full-width status ribbon) replaces the metric
    tiles; the status timeline and latency heroes share the `ChartCard`
    chrome; the auto-generated charts become a prioritized, click-to-expand
    2-up tile grid (collector ids demoted to hover titles); the anomaly
    Expected/Trend derivation is consolidated into one tested module shared by
    the latency hero and the tiles.

  BREAKING CHANGES: `recharts` is removed from `@checkstack/healthcheck-frontend`
  (and the unused dependency from `@checkstack/ui`); the
  `HealthCheckStatusTimeline` and `SparklineTooltip` components are deleted.
  Extensions rendering into `HealthCheckDiagramSlot` should build on the
  `@checkstack/ui` chart primitives instead.

- c55d7c6: Rebuild the health-check run history as a master-detail split view.

  - `@checkstack/ui` gains `SplitPane` (master-detail grid with independently
    scrolling columns; the detail column hides below `md` so callers present
    mobile detail in a `Sheet`) and `VirtualList` (windowed list built on the
    new `@tanstack/react-virtual` dependency), both with Storybook stories.
  - The run-history detail page pins the run detail beside a virtualized run
    list instead of mounting it above the table, so selecting a run never
    scrolls the list away. The selected run stays in the URL (deep links keep
    working), gains prev/next navigation with page fall-through, ArrowUp/Down
    keyboard walking, a loading skeleton, and an explicit "run not found"
    retention message. The raw run payload becomes viewable for the first time
    in a Raw payload tab.
  - The list ends, on its last page, with an explicit "Aggregated before
    <date>" divider followed by the pre-retention aggregate buckets instead of
    an unexplained empty page. The retention config read falls back to the
    platform default for system-owner viewers without configuration access.
  - `HealthCheckRunsTable` turns selection into a prop (`onRowSelect` /
    `selectedRunId`), gains keyboard operability (`role="button"`, Enter/Space,
    focus ring, `aria-current`) and a status-toned selected-row accent; its
    timestamp shows the exact datetime on hover for every viewer. The drawer
    reuses it and opens run details in a nested sheet instead of ejecting to
    the history page; its hand-rolled source filter is replaced by a shared,
    tokenized `SourceFilterPills` (removing the raw orange Tailwind colors).

  BREAKING CHANGES: `HealthCheckRunsTable` no longer navigates on row click by
  itself; callers pass `onRowSelect`. Its row type's `result` field is now
  optional.

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/frontend-api@0.13.2
  - @checkstack/template-engine@0.4.10

## 1.23.0

### Minor Changes

- faf98f5: Security: config secrets (health-check strategy/collector credentials such as
  SSH passwords, DB credentials, HTTP auth, and integration connection
  credentials) ride ONE shared, domain-agnostic extraction channel instead of
  being stored as plaintext or re-implemented per plugin.

  New primitive and shared service:

  - `configSecret({ id })` (in `@checkstack/backend-api`) declares an
    extraction-channel secret keyed by a STABLE `id`, independent of field name or
    position, so renaming or reordering a field never orphans its value. Use it
    (not `configString({ "x-secret": true })`) for any credential whose config is
    relayed to a satellite, projected to AI, or diffed by GitOps. `validateSecretIds`
    rejects, at plugin registration, an `x-secret` field with no `id`, a duplicate
    `id`, or a secret nested in an un-keyable container (array / record / tuple /
    map) - so a mis-keyable schema fails boot rather than at run time.
  - `ConfigSecretChannel` (in `@checkstack/secrets-backend`) is the single
    extract / inflate / collect / redact / merge / delete / prune implementation.
    Health-checks and integration connections both BIND it to their own scope
    (marker prefix + internal-secret key layout); neither re-implements the walk.

  Lifecycle (both bindings):

  - **Write**: an inline value is extracted into the encrypted internal secret
    store; the stored config keeps only an opaque marker. `${{ secrets.NAME }}`
    references are stored verbatim and resolve through the active backend (local
    or Vault) at run time.
  - **Read**: configuration and connection reads strip `x-secret` values and
    internal markers while keeping `${{ secrets.NAME }}` references visible; the
    AI `getConfigurations` tool and create/update responses are redacted too. A
    value never reaches a browser or an AI model context.
  - **Run**: the core executor inflates markers/references in memory just before
    the client is built. Satellites receive markers only and fetch values
    just-in-time over the authenticated WS channel, per run, never persisted, then
    fail CLOSED if any marker/reference survives resolution.
  - **No orphan**: clearing a secret, removing a field/collector, swapping an
    inline value for a reference, updating a connection, or deleting a
    configuration/connection deletes the now-unreferenced internal secret. Cleanup
    is schema-free (scans markers by prefix) and best-effort on delete, so it works
    even when the owning plugin is uninstalled and never blocks a delete.
  - **Forged-marker safe**: extract/inflate key each internal secret by the
    SCHEMA leaf's stable `id`, never by an id parsed out of a stored marker string,
    so a crafted marker can never resolve or delete another scope's secret.

  Health-checks additionally get an idempotent, advisory-locked backfill that
  moves pre-existing plaintext values into the internal store, and per-config-id
  locking so concurrent writers across pods can never leave a dangling marker.
  Integration connection credentials keep their released `__connref__:` marker
  prefix and key layout (id equals the flat field name), so existing stored
  connections are byte-compatible.

  BREAKING CHANGES:

  - Configuration and connection reads no longer include `x-secret` field values
    (clients must treat blank-on-save as keep-existing; the bundled editors
    already do).
  - Satellites must be upgraded together with the core: an old satellite cannot
    resolve the markers a new core stores, so its credentialed checks fail until
    upgraded.

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0
  - @checkstack/frontend-api@0.13.1
  - @checkstack/template-engine@0.4.9

## 1.22.0

### Minor Changes

- 259b93c: Surface scheduled (upcoming) maintenances on the dashboard.

  The dashboard now shows a "Planned maintenances" section listing the soonest
  scheduled maintenance windows (not yet started), each deep-linking to its
  detail page. Previously scheduled windows were invisible on the dashboard until
  they went live - operators had no at-a-glance view of upcoming planned work.

  Only `scheduled` windows are listed. In-progress windows continue to surface as
  per-system signals via the existing signals filler; showing them here too would
  duplicate. The section renders nothing when there are no upcoming windows, so
  the dashboard stays calm.

  Dashboard sections are now registered as individual `DashboardSlot` extensions
  with a `priority` metadata field, rendered sorted ascending. This replaces the
  single monolithic `dashboard-main` extension and lets plugins position their
  dashboard contributions relative to the platform-owned sections without a fixed
  slot per position. Priority layout:

  - 0: Welcome banner + getting-started checklist + queue-lag alert
  - 5: Active announcements
  - 10: System health overview
  - 20: Planned maintenances (new)
  - 30: Recent activity feed

  `SectionHeader` now accepts an optional `actions` prop for right-aligned
  controls, and both "System health" and "Planned maintenances" use it for
  consistent header styling.

- 692fa18: Add a searchable, stably-sorted system picker to maintenance and incident editors.

  The "Affected Systems" picker in the maintenance and incident editors was a
  plain inline checkbox list that was neither sorted nor searchable, so the
  order jumped between renders and finding a system in a large catalog meant
  scrolling. Both now use a shared `SystemMultiSelect` component that sorts
  systems by name (case-insensitive, natural numeric order) once per render and
  adds a substring search box, with a "{n} selected" count.

  `SystemMultiSelect` is now exported from `@checkstack/ui`. The status-page
  builder's inline duplicate of the same component is removed in favour of the
  shared one.

### Patch Changes

- 0d912a3: Make `Checkbox` an accessible control. It was a bare `<div>` with an `onClick` -
  not keyboard-focusable, no `role="checkbox"`/`aria-checked`, and a wrapping
  `<label>` could not forward clicks to it (so clicking a row label next to it did
  nothing). It now renders a real, transparent, keyboard-focusable native
  `<input type="checkbox">` over the styled visual box: Space toggles it, it has a
  focus-visible ring, and label clicks work. Fixes multi-select rows (e.g. an
  incident/maintenance editor's "Affected Systems") where clicking the system name
  failed to toggle selection.
- a07b375: Fix inline-script editor `Response` type missing `ok`/`status`/`body` (and
  `Request`/`Headers`/`fetch` members).

  The editor's Monaco virtual filesystem bundled `@types/node` and `bun-types`
  but not `undici-types`, which both packages reference via
  `import("undici-types").Response` for the concrete fetch-API members. With
  `undici-types` absent those imports resolved to `any`/`{}`, so the global
  `Response` collapsed to just the `headers` override `bun-types` adds. The
  stdlib-types generator now bundles `undici-types` alongside `@types/node` and
  `bun-types`.

- Updated dependencies [d9f4654]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [259b93c]
- Updated dependencies [0d912a3]
  - @checkstack/frontend-api@0.13.0
  - @checkstack/common@0.19.0
  - @checkstack/template-engine@0.4.8

## 1.21.0

### Minor Changes

- baf9b6e: Script health-check editors now surface the assigned environment.

  Inline TS/JS health checks autocomplete `context.environment` (the optional
  `{ id, name, fields }` the run resolves to), with `fields` typed
  `Record<string, unknown>` so values are narrowed before use (the API/GitOps
  write path allows arbitrary JSON, not just the UI's string key/value pairs).
  Shell health checks now suggest the `CHECKSTACK_ENV_ID` / `CHECKSTACK_ENV_NAME`
  run-context variables (with the per-field `CHECKSTACK_ENV_<FIELD>` naming
  convention documented inline). The runtime already injected these; this only
  adds the editor type definitions and `$`-completion hints, and flows through to
  the regenerated `@checkstack/sdk/healthcheck` types.

## 1.20.0

### Minor Changes

- defb97b: fix(mobile): make the nav drawer fully scrollable and de-clutter the navbar

  The mobile navigation drawer (`Sheet`) spanned the layout viewport
  (`inset-y-0 ... h-full`), so on a phone its bottom - and the last menu items -
  sat behind the browser URL bar and could not be reached. The sheet is now bound
  to the dynamic viewport (`h-[100dvh]`, top-anchored), so it ends at the visible
  bottom and scrolls to the last item.

  The "Checkstack" wordmark in the navbar is now hidden below the `sm` breakpoint
  (the logo still anchors the home link), freeing space on the cramped mobile
  navbar.

- defb97b: feat(ui): add a Stepper primitive

  Add a presentational `Stepper` step-indicator component and a `useStepper` state
  hook for building guided multi-step flows (used by the new "create your first
  check" onboarding wizard). Completed steps are navigable; the active step is
  highlighted; future steps are muted. Animations are disabled on low-power
  devices via `usePerformance`.

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/frontend-api@0.12.1
  - @checkstack/template-engine@0.4.7

## 1.19.0

### Minor Changes

- 2e20792: Serve public status pages from the lean bundle, and stop the SPA entry pulling the whole UI kit

  Public status pages used to render inside the full admin app on same-origin
  paths, so opening one booted every plugin (and its eager slot components) and the
  entire `@checkstack/ui` barrel.

  - **Lean public bundle for public paths.** New platform extension point
    `publicPathExtensionPoint` lets a plugin declare same-origin public path
    prefixes; the backend advertises them via `/api/config` and the inlined boot
    blob. The SPA entry now loads the minimal public bundle (no admin app, no
    plugin loader, no eager plugin components) for those paths, driving the slug
    from the URL. A status page no longer loads any admin frontend code.
  - **Entry no longer imports the `@checkstack/ui` barrel.** `ThemeProvider` /
    `DensityProvider` moved from `main.tsx` into each bundle's root (`App` and
    `public-app`), cutting the critical-path preload from ~280 KB to ~0.5 KB gz on
    both bundles (the barrel now loads only inside the bundle that needs it).
  - **public-app provider fix.** Added the missing `ToastProvider` (required by
    `PerformanceProvider`) so the public bundle renders standalone.
  - **Local plugins load as parallel chunks.** The bundled plugins moved from one
    eager `import.meta.glob` chunk to per-plugin lazy chunks downloaded in
    parallel. They are still registered before first render (the shell chrome
    depends on plugin-contributed APIs such as the auth plugin's `auth.api`), and
    remote plugins continue to load after first paint and register reactively.
  - **Tree-shakeable barrels.** `@checkstack/ui`, `auth-frontend`,
    `command-frontend`, `signal-frontend`, and `announcement-frontend` now declare
    `sideEffects` (CSS only), so importing one provider/hook no longer drags a
    whole package's components into the shell. `AnnouncementBanner` also lazy-loads
    its Markdown renderer, keeping ~98 KB of react-markdown out of first paint.

  BREAKING CHANGE: status-page route ids now match the `statuspage` plugin id (the
  frontend route registry requires this). URLs change: the admin builder moves from
  `/status-pages` to `/statuspage` (and `/status-pages/:id` to `/statuspage/:id`),
  and the public page moves from `/status/:slug` to `/statuspage/view/:slug`. Update
  any bookmarks or external links to published status pages.

### Patch Changes

- Updated dependencies [2e20792]
  - @checkstack/frontend-api@0.12.0
  - @checkstack/common@0.17.0
  - @checkstack/template-engine@0.4.6

## 1.18.0

### Minor Changes

- 748dc50: Fix automation expression fields and harden the Jira search action so actions are reliable to author.

  - **Expression fields reject `{{ }}` at save time.** `when` / `conditions` / a `condition` guard / `wait_until.condition` / a trigger or `wait_for_trigger` `filter` / `repeat.for_each|while|until` / `numeric_state.value` are BARE expressions and reference fields directly. Wrapping one in `{{ }}` (template syntax) used to pass validation and then throw a parse error at dispatch time. A new schema refinement (`collectExpressionDelimiterIssues`) now blocks the save (create / update / GitOps / editor) with a clear message. The misleading "Template returning truthy/falsy" schema descriptions are reworded to say "bare expression (no `{{ }}`)".
  - **Fixed three built-in templates** that wrapped their `when` condition in `{{ }}` (`ai-triage-file-jira-bug`, `jira-comment-transition-on-recovery`, `ai-severity-escalation`) and the webhook-subscription migration that emitted a `{{ }}`-wrapped `systemFilter` condition.
  - **The artifact-wiring validator now scans bare expression conditions**, not just `{{ }}` template spans, so a dropped `<artifactType>` segment (e.g. `artifacts.find.found` instead of `artifacts.find.issue_search.found`) is still caught in a `when` / `condition`.
  - **Jira `search_issues` correlation overhaul.** `statusCategory` is now a dropdown (`new` / `indeterminate` / `done`) instead of free text. A new `labels` filter (`labels in (...)`, AND of all labels) is the reliable way to find the ticket for a specific system, and the two Jira built-in templates now tag issues with a stable `checkstack-sys-<systemId>` label on create and search by it instead of fuzzy `summaryContains`. A search whose CONFIGURED filter renders empty now fails loudly instead of silently broadening to "every ticket in the project". Results are ordered `created DESC` so `firstIssueKey` is deterministic.
  - **Fixed `{{ }}` autocomplete hiding upstream artifacts in raw config fields.** The raw multi-type editor (used by Jira `summary` / `description` and every other `["raw"]` action-config field) matched its autocomplete query without trimming the leading space after `{{`, so typing `{{ arti` produced the query `" arti"`, which matched nothing — the popup emptied the instant a letter was typed and `artifacts.*` (and all other fields) never appeared. The query is now trimmed before matching (the autocomplete logic was extracted to a pure, unit-tested helper). This was most visible on an action nested in a `choose` branch, where upstream artifacts are exactly what you reference. The popup rows also now keep the distinguishing leaf segment (`…analysis.summary`) visible instead of end-truncating every deep path to an identical shared prefix.
  - **Editor UX: expression vs template is now visible.** `TemplateValueInput` gains a `mode` prop; in `expression` mode it shows a focus hint ("reference fields directly, without `{{ }}`") and an inline error the moment a `{{ }}` delimiter is typed, instead of failing only at save / run time. Every expression-field editor (conditions, trigger / `wait_for_trigger` filters, `repeat` for_each/while/until, `window.partitionBy`) now runs in expression mode, and their misleading "Filter template" / "Condition template" labels and `{{ }}` placeholders are corrected.
  - **AI assistant guidance corrected.** The `building-automations` doc (bundled into the AI docs index) no longer tells the model to wrap a condition in `{{ }}`.
  - **Jira provider docs corrected.** The setup help advertised a fabricated nested `payload.system.name`; platform events expose flat `systemId` / `systemName`, so the example payload and template-syntax snippet now use the real flat shape.

  BREAKING CHANGE: An automation definition that wrongly wrapped a condition / filter in `{{ }}` is now rejected on save. These definitions already failed at run time; re-save them with the braces removed (e.g. `artifacts.find.issue_search.found != true`).

## 1.17.0

### Minor Changes

- 8cad340: Fold the typed-phrase confirmation gate into the shared `ConfirmationModal`.

  `ConfirmationModal` now accepts an optional `confirmPhrase` (plus
  `confirmPhraseLabel` and `confirmPhrasePlaceholder`): when set, it renders an
  input and keeps the confirm button disabled until the typed value matches the
  phrase exactly. The typed value resets whenever the modal reopens. The `message`
  prop is widened from `string` to `React.ReactNode` so callers can pass rich
  descriptions; existing string call sites are unaffected. A pure
  `isConfirmPhraseSatisfied` predicate backs the enable/disable logic and is unit
  tested.

  The pluginmanager install and uninstall flows now use `ConfirmationModal` with
  `confirmPhrase`, and the parallel hand-rolled `TypedConfirmModal` (which lacked
  focus trap, Escape-to-close, scroll-lock, and focus restoration) is removed.
  Behavior and UX (phrase gate, danger/warning styling, confirm action) are
  preserved, now on the accessible Radix Dialog base.

- 8cad340: Design-system rework: a premium, consistent UI language across the platform.

  Foundation (`@checkstack/ui` + the shared Tailwind preset):

  - A token system wired into the shared preset so it generates app-wide: a
    surface elevation ramp (`surface` / `surface-2` / `surface-inset`), the
    aurora gradient stops, a colorblind-safe `status` triad, and `grid-line`.
  - A density model (`comfortable` / `compact`) via `--d-*` vars + `DensityProvider`
    / `useDensity`, with a user-menu density toggle, plus the polished
    skeleton / empty / error state set.
  - Honest, token-driven chart primitives (`TimeSeriesChart`, `Sparkline`,
    `RadialGauge` / aurora hero, `RequestWaterfall`, `UptimeRibbon`).
  - A signature aurora moment per page: `PageHeader` paints its icon strokes with
    the aurora gradient and adds a hairline; `Card` gains soft layered depth.

  Shell + surfaces:

  - The app shell adopts the elevation ramp (header `surface-2`, sidebar
    `surface`, content on the ambient base).
  - The system-health dashboard, health-check latency / single-run views, and the
    SLO dashboard are reskinned onto the primitives (aurora confidence gauge,
    honest p50/p95 latency, request waterfall, number-led status cards).

  App-wide adoption + premium rework:

  - Every plugin frontend adopts the tokens, status triad, density, and elevation.
  - The highest-impact surfaces in each plugin are then redesigned to a premium
    bar: real depth, number-led hierarchy, multi-encoded status (pill + dot +
    accent stripe), and refined list/table density. Several plugins extract pure
    tone/label/format logic into unit-tested modules.

  Alerts:

  - Every alert/callout is unified onto a single premium `Alert` (depth surface +
    status-accent stripe + toned icon chip, variant-driven).

  BREAKING CHANGE: the duplicate `InfoBanner` component (and its sub-components)
  is removed; use `Alert` instead - it is a drop-in replacement with the same
  variants and composable parts.

- 8cad340: Add a finer per-run transport timing breakdown to health checks.

  Each run now records an optional structured `metadata.timings` (DNS, connect,
  TLS, wait/time-to-first-byte, transfer, and a `processing` catch-all for
  non-HTTP operation time). The run-detail view renders the phases it has, in
  transport order, and falls back to the previous Connection + Processing split
  for older runs that lack the finer data.

  For HTTP the request is issued verbatim through `fetch` (original URL, headers,
  and body), so request behavior is identical to a plain `fetch`. The timing is
  measured around it: `fetch` resolves at the response headers, so wait
  (time-to-first-byte) and transfer (body) are measured exactly on the request,
  DNS is timed at the resolve step, and connect/TLS come from a short-lived,
  best-effort raw `net`/`tls` probe to the same already-validated IP (the request
  socket exposes no connect/handshake events on the Bun runtime). The probe is
  timing-only and never fails the check. The probe validates the TLS certificate
  (against the original hostname via SNI) like the real request does - it does not
  disable certificate validation; an unverifiable cert simply yields no TLS-phase
  timing rather than aborting. Other transports surface the connect and operation
  times they already measure.

  The SSRF guard now validates the resolved host (rejecting cloud-metadata /
  link-local and operator-denied ranges) as a pre-flight check and no longer pins
  the request to the resolved IP. Pinning rewrote the URL to the IP literal and
  moved the host to the `Host` header, which breaks HTTP/2 origins (their
  authority comes from the URL's `:authority`, not `Host`) - that is why real
  hosts such as `google.com` started answering 404/429 instead of 200. The
  pre-flight validation keeps blocking static metadata/link-local targets and
  direct denied IP literals; the only thing dropped is DNS-rebind TOCTOU
  protection (a narrow window that pinning closed at the cost of breaking
  legitimate HTTP/2 requests).

  The run-detail "slowest" badge no longer collides with the timing bar, and a
  genuinely sub-millisecond phase reads as "<1 ms" instead of a bare "0 ms".

- 8cad340: Improve sidebar navigation and information architecture:

  - Split the overloaded "Configuration" group into focused sections: "Settings"
    (Auth Settings, Teams, Secrets, Notification Settings), "Platform" (Plugins,
    GitOps, Integrations, Infrastructure), and "Developer" (Script Packages,
    Script Sandbox).
  - Unify nav active-state on a single shared `isNavRouteActive` helper so the
    sidebar rail and the shared `NavItem` both prefix-match section roots
    (child/detail routes now highlight the parent entry consistently).
  - Mark the external Docs entry with an external-link icon so it is clear which
    entries leave the app.
  - Add an "Expand all" affordance to recover from a fully-collapsed sidebar.
  - Flatten single-entry groups (e.g. Automation) into top-level items, skipping
    the redundant group header.
  - Add an in-drawer search entry to the mobile navigation (opens the Cmd+K
    palette) and auto-expand the group containing the active route when the
    drawer opens.

- 8cad340: Accessibility: rebuild overlays on accessible primitives and add form error/required affordances.

  - `ConfirmationModal` is now built on the accessible `Dialog` primitive: focus
    trap, Escape-to-close, focus restoration to the trigger, and body scroll-lock.
    Its confirm button now goes through the shared `Button` variant system
    (`destructive` for `danger`) instead of a re-implemented class string. Public
    prop API is unchanged.
  - `Tooltip` is rebuilt on `@radix-ui/react-tooltip`: the trigger is a focusable
    button (keyboard- and screen-reader-reachable), Radix supplies `role="tooltip"`
    and collision-aware placement, and content portals into the nearest
    Dialog/Sheet when nested. The `{ content, className }` API is unchanged; a new
    optional `children` prop allows a custom trigger.
  - Form primitives gain additive accessibility props: `Input` accepts `invalid`
    (destructive styling + `aria-invalid`), `Label` accepts `required` (token-
    colored `*` plus an `sr-only` "(required)" so the requirement is not color-
    only), and a new `FormError` component renders `role="alert"` inline errors.
    `DynamicForm`/`FormField` wire these (`aria-invalid` + `aria-describedby`) for
    fields with inline validation errors. No existing call site changes.

- 8cad340: Add a shared formatting module (`@checkstack/ui` `src/formatting/`) of pure,
  framework-agnostic, locale-aware helpers, re-exported from the package root:

  - `formatDate(date)` / `formatDateTime(date)` - short locale-aware date / date-
    time strings. They pass an `undefined` locale (runtime locale) rather than a
    hardcoded one, accept `Date | string | number`, and return `""` for absent or
    invalid input.
  - `formatRelativeTime(date)` - "5 minutes ago" / "in 2 hours" via `date-fns`'
    `formatDistanceToNow` (the single chosen relative-time engine).
  - `formatNumber(n, opts?)` - locale-aware thousands separators via
    `Intl.NumberFormat` (integer display by default).
  - `formatBytes(bytes, opts?)` - defaults to BINARY units (1024-based,
    KiB/MiB/GiB) to match the cache runtime panel; pass `{ binary: false }` for
    decimal (1000-based) units.
  - `formatPercent(value, opts?)` - input is a 0-1 ratio by default (`0.42` ->
    "42%"); pass `{ alreadyPercent: true }` for a 0-100 input, plus a
    `fractionDigits` option.
  - `formatDuration(ms)` - compact "2h 5m" / "30s" / "500ms" durations.

  This is purely additive; existing inline call sites are not yet migrated.

- 8cad340: Add four shared UX primitives to `@checkstack/ui`.

  - `Breadcrumb`: an accessible breadcrumb trail (`<nav aria-label="Breadcrumb">`
    - ordered list, current page marked `aria-current="page"`). `PageHeader` and
      `PageLayout` gain optional `breadcrumbs` (and `onBreadcrumbNavigate`) props
      that render it above the title; existing pages are unaffected (opt-in).
  - `CopyableValue`: a value plus copy button with toast feedback, an optional
    `shownOnce` warning style, and auto-select-on-mount for keyboard copy.
    Generalises the duplicated secret/DNS-record copy patterns.
  - `useUnsavedChanges`: a dirty-form guard that installs a `beforeunload`
    listener and intercepts in-app navigations via react-router's `useBlocker`,
    exposing `isBlocked` / `confirmDiscard()` / `cancelDiscard()`.
  - `useKeptPrevious`: keeps the previously-rendered list during a refetch to
    avoid layout jump and reports `isStale` for dimming.

### Patch Changes

- 8cad340: Consolidate the two search-trigger affordances onto a single source of truth.

  The hero `CommandPalette` (in `@checkstack/ui`) and the wired navbar trigger
  (`NavbarSearch` in command-frontend) had drifted in copy and shortcut-hint
  rendering. Both now draw their wording and keyboard hint from one shared place:

  - New `SEARCH_TRIGGER_LABEL` / `SEARCH_TRIGGER_PLACEHOLDER` constants and a
    platform-aware `SearchShortcutHint` component (⌘K on Mac, Ctrl+K elsewhere) in
    `@checkstack/ui`, consumed by both triggers so the copy and shortcut can no
    longer diverge.
  - The hero placeholder was corrected from the over-promising "Search systems,
    incidents, or run commands..." to the accurate "Search and commands...", and
    it now renders the same Mac/non-Mac shortcut hint the navbar uses.

  No behavioral change to the global Cmd/Ctrl+K listener.

- 8cad340: DynamicForm: clearing a number/integer field now maps to `undefined` instead of `NaN`, so empty values flow through the normal required-field path and partially-typed input (e.g. `-`, `1.`) no longer thrashes form state. Removing a non-trivial array item (a row with any user-entered value) is now gated behind the shared accessible `ConfirmationModal`; empty / just-added rows are still removed immediately.
- 8cad340: Fix an orphaned modal scrim that could block clicks after a Sheet/Dialog closes.

  The shared `Dialog` and `Sheet` overlays previously carried a
  `data-[state=closed]` exit animation. Because the overlay is a full-screen,
  `pointer-events: auto` scrim, that exit animation made its removal depend on
  an `animationend` event reaching Radix's `Presence` state machine. When a
  second dialog/sheet opened while the first was still mid-close (for example,
  closing an automation trigger Sheet and immediately opening the "Add step"
  Dialog), the closing overlay's animation could be interrupted and its
  `animationend` never landed. `Presence` then stayed in `unmountSuspended` and
  the dim scrim was orphaned in the DOM, intercepting every subsequent click
  (the Save button appeared visible and enabled but clicks never landed).

  The overlay now animates in only. With no exit animation,
  `getComputedStyle(overlay).animationName` is `"none"` on close, so Radix
  unmounts the overlay synchronously - no event dependency, no orphan. The
  dialog/sheet Content still animates out, so the visible motion is unchanged.
  Scroll-lock, focus return, and the nested-sheet portal-into-content behavior
  are untouched.

- 8cad340: Improve small-viewport layout and touch targets across several admin surfaces.

  The announcement editor's two `grid grid-cols-3` form rows (Severity / Visibility
  / Display Mode and Status / Starts / Expires) now stack with
  `grid-cols-1 sm:grid-cols-3`, so the three `Select` controls are no longer
  crushed into ~100px columns inside the dialog on a phone. The GitOps provenance
  summary cards switch from a fixed `grid-cols-4` to `grid-cols-2 sm:grid-cols-4`
  so the counts and labels do not overflow at narrow widths.

  The shared `IDELayout` now becomes two-pane at `md` instead of only `lg`, giving
  tablets a side-by-side tree + editor, and the `IDEStatusBar` issue list now wraps
  (`flex-wrap`) instead of hiding issues behind a horizontal scroll.

  Inline icon-only action buttons that previously used `size="sm"` (36px tall) now
  use `size="icon"` (40px square) to meet touch-target guidance: the announcement
  table/card edit and delete actions, and the status-page builder block
  move-up/move-down/remove actions. These are styling-only changes with no behavior
  or layout-structure changes beyond the responsive breakpoints noted above.

- 8cad340: Add recovery actions to the 404 page and make infrastructure tabs deep-linkable.

  The `NotFound` page now offers two secondary recovery actions alongside "Back
  to Dashboard": a "Search" button that opens the global command palette (⌘K /
  Ctrl+K) and a "Browse docs" link to the user guide. The playful falling-"4"
  design is unchanged.

  The Infrastructure Settings page now drives its active tab from a `?tab=<id>`
  URL search param instead of local component state, so the selected tab
  (Queue/Cache/…) is linkable, bookmarkable, and restored on reload. It falls
  back to the first visible tab when the param is absent or invalid.

- 8cad340: Make toast placement responsive and cap the visible toast stack.

  The toast container was hard-pinned to `top-4 right-4` with a `max-w-md` width
  on every viewport and no limit on how many toasts stacked at once. On narrow
  screens that produced a cramped, off-to-the-side column that could grow without
  bound.

  Toasts now render full-width inset at the bottom (`inset-x-4 bottom-4`) below
  `sm`, and revert to the familiar top-right card stack (`sm:top-4 sm:right-4`,
  `sm:max-w-md`) from `sm` upward. At most three toasts render at once; any older
  queued toasts surface a subtle "+N more" indicator and become visible as the
  most-recent ones auto-dismiss or are dismissed. Per-toast auto-dismiss,
  hover-to-pause, and the public `toast.success/error/warning/info/show` API are
  unchanged.

- 8cad340: Align a few components with semantic design tokens and the library's
  focus-visible convention. `StatusCard`'s gradient variant now derives from
  `--primary` (`from-primary to-primary/80 text-primary-foreground`) instead of
  hardcoded indigo/purple and literal `text-white`, so it tracks the theme.
  `LoadingSpinner`'s track uses `border-muted border-t-primary` instead of
  `border-indigo-200 border-t-indigo-500`. The `Dialog` and `Sheet` close ("X")
  buttons now use `focus-visible:ring-*` to match `Button`/`Checkbox`, so the
  ring only shows on keyboard focus. No behavioral or visual changes beyond the
  token/theme alignment.
- 8cad340: UX consistency sweep in the shared UI library:

  - `TerminalFeed` now formats its entry timestamps with the shared, locale-aware
    `formatTime` helper instead of a hardcoded `en-US` `toLocaleTimeString`, so
    the terminal clock follows the runtime locale. Added `formatTime` to
    `@checkstack/ui`'s formatting module (24-hour time-of-day with seconds).
  - Swapped raw success palette literals for the semantic `--success` token so
    success states render consistently and respect dark mode: `ScriptTestPanel`
    (`text-emerald-500` -> `text-success`), `IDELayout` status bar
    (`text-green-500` -> `text-success`), and `EditableText`'s save button
    (`text-green-*`/`dark:` variants -> `text-success hover:text-success/80
hover:bg-success/10`).

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/common@0.17.0
  - @checkstack/frontend-api@0.11.1
  - @checkstack/template-engine@0.4.6

## 1.16.2

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/frontend-api@0.11.0

## 1.16.1

### Patch Changes

- 551eaa9: Fix native scrollbars and form controls staying light in dark mode.

  The app never declared a `color-scheme`, so Chromium/Edge and Firefox painted
  native scrollbars (e.g. the sidebar) and form controls in the OS default (light)
  regardless of the active theme. Declaring `color-scheme: light` / `dark` on
  `:root` / `.dark` makes them follow the theme.

- Updated dependencies [d2077bd]
- Updated dependencies [9ab73c5]
  - @checkstack/common@0.16.0
  - @checkstack/frontend-api@0.10.0
  - @checkstack/template-engine@0.4.5

## 1.16.0

### Minor Changes

- 6005271: Add AI "skills" - reusable prompt templates for the chat assistant and the
  `ai_analyze` automation action. A skill bundles a system-prompt fragment, an
  optional starter prompt, and (for analyze) suggested output fields, tagged with
  the surfaces it targets.

  Skills come from two sources merged into one catalogue: builtin skills
  contributed by core/plugins via the new `aiSkillExtensionPoint`, and GLOBAL
  user skills authored by operators (new `ai_skill` table) and visible to everyone
  who can read skills. New access rules `ai.skill.read`, `ai.skill-create.manage`
  (a dedicated create permission), and `ai.skill.manage` (edit/delete, author-only
  with admin moderation) gate the feature - all default-on, admin-revocable.

  The chat composer gains a skill picker (its system prompt seeds the turn, its
  starter prompt seeds the message box); the `ai_analyze` action gains an optional
  `skillId` that seeds the system prompt, prompt (when blank), and output fields
  (when none) - explicit config always wins. A new "AI skills" settings page lets
  operators browse, view full details (prompts + output fields), publish, edit,
  and delete their global skills. Ships six builtin skills across chat and analyze.

  To support rich pickers, `@checkstack/ui`'s `DynamicForm` gains a `catalog`
  options style (`x-options-style: "catalog"`, with resolver options carrying an
  optional `description`) that renders a browsable modal of cards instead of a
  plain Select, and `@checkstack/backend-api` propagates the new annotation. The
  shared `PageHeader` now wraps a long subtitle beside its actions instead of
  letting them overlap.

### Patch Changes

- Updated dependencies [079369a]
  - @checkstack/template-engine@0.4.4

## 1.15.1

### Patch Changes

- 56e7c75: Hide navigation, actions and links that the current user cannot use, so anonymous
  and read-only users no longer see entries that lead to "Access Denied" or to
  actions the server would reject.

  - **Sidebar**: a nav entry can now declare a dynamic `nav.isVisible({ accessRules, isAuthenticated })` predicate (in addition to the static `accessRule`). A group whose every entry is filtered out is no longer rendered. The filtering/grouping logic is extracted to a pure, unit-tested helper.
  - **Infrastructure**: its sidebar entry is shown only when the user can READ at least one contributed tab (queue, cache, …), instead of always (it previously had no static rule because tabs are contributed at runtime).
  - **Notification Settings**: hidden from anonymous users - notifications are per-user, so an anonymous visitor can't have any.
  - **Anomaly Mute / Suppress**: the "Mute" / "Mute all" controls (a per-user preference) are hidden from anonymous visitors; the "Suppress" control is gated on `anomalyAccess.feed.manage`. Both were previously always visible.
  - **Dashboard**: the "Open Catalog" actions (which open the manage-only Catalog config page) are hidden from users without `catalogAccess.system.manage`, and the "View catalog" link is gated on `catalogAccess.system.read`.
  - **Dashboard status signals**: the per-system status rows contributed by plugins (`SystemSignalsSlot`) now render as a LINK only when the user can open the target, and as plain text otherwise. `SystemSignal` gains an optional `accessRule`; the healthcheck, anomaly, and dependency fillers set it for their gated targets (check-history / assignments / dependency-map). Signals pointing at ungated pages (incident / maintenance / SLO detail) stay links.
  - **Plugin Manager**: the "Install plugin" button (which opens the install-gated page) is hidden from users with only `plugin` view access.
  - **Satellites**: the page is entirely manage-gated, but its route/sidebar entry was gated on `read`, so read-only users saw the nav item and hit "Access Denied" on click. The route and nav entry now require `satellite.manage`.

  The `@checkstack/ai-backend` bump is only the regenerated bundled docs index
  (the frontend routing guide gained the `nav.isVisible` section); no code change.

  **BREAKING (`@checkstack/frontend-api`):** the `AccessApi` interface gains a
  required `useIsAuthenticated()` method. Custom `AccessApi` implementations must
  add it (it returns `{ loading, isAuthenticated }`). The built-in auth
  implementation and the no-auth fallback already do. `NavEntry` also gains an
  optional `isVisible` predicate (purely additive).

- 56e7c75: Fix frontend access checks to use FULLY-QUALIFIED access-rule ids, and resolve
  the anonymous role on the frontend.

  Granted access-rule ids are stored fully-qualified as `{pluginId}.{ruleId}` (e.g.
  `incident.incident.read`) so two plugins defining the same short rule id never
  collide. The frontend, however, was checking the UNqualified id (`incident.read`)
  via `isAccessRuleSatisfied`, so every check failed for any user without the `*`
  (admin) grant - masked in development because dev-auth grants `*`. This silently
  broke ALL non-admin frontend gating (route guards, sidebar entries, and
  `useAccess`-based button/link gating).

  - **`@checkstack/common`**: `AccessRule` now carries a REQUIRED owning `pluginId`;
    `access()` / `accessPair()` require and stamp it; `isAccessRuleSatisfied`
    qualifies the rule (`{pluginId}.{id}`, plus the manage->read escalation) and
    matches ONLY the qualified form. There is intentionally NO unqualified fallback
    - matching a bare id would let one plugin's grant satisfy another plugin's
      identically-named rule (a cross-plugin privilege-escalation flaw). Every plugin
      that defines access rules now passes its own `pluginId`.
  - **`@checkstack/backend`**: `pluginManager.getAllAccessRules()` no longer strips
    the `pluginId` field (the rule `id` is already fully-qualified for the DB sync).
  - **Route guard** (`@checkstack/frontend` / `@checkstack/frontend-api`) now
    checks the FULL rule object (so it qualifies and escalates), not a bare id.
  - **Anonymous role on the frontend**: the `accessRules` procedure is now
    `public`, returning the configurable anonymous role's grants to unauthenticated
    callers; `useAccessRules` fetches them for guests instead of returning an empty
    set. So anonymous UI now reflects exactly what the anonymous role is allowed -
    which an admin can change (`isPublic` is only the seeded default).
  - Incident / maintenance / SLO detail routes are now read-gated (their read rule
    is an `isPublic` default, so the anonymous role holds it unless an admin
    revokes it); their dashboard status signals carry that rule and render as a
    link only when the viewer may open it.

  **BREAKING (`@checkstack/common`):** `AccessRule.pluginId` is now REQUIRED, and
  `access()` / `accessPair()` require a `pluginId` option. `isAccessRuleSatisfied`
  matches ONLY the fully-qualified `{pluginId}.{ruleId}` form - the previous
  unqualified fallback is removed, because it was a cross-plugin
  privilege-escalation flaw. Any code constructing an `AccessRule` or calling
  `access()`/`accessPair()` must supply the owning `pluginId`.

  Verified live against an anonymous caller: read pages resolve (qualified match),
  manage actions are denied, manage->read escalation and `*` still work.

- Updated dependencies [56e7c75]
- Updated dependencies [56e7c75]
  - @checkstack/frontend-api@0.9.0
  - @checkstack/common@0.15.0
  - @checkstack/template-engine@0.4.3

## 1.15.0

### Minor Changes

- fb705df: Upgrade React 18 to React 19 across the platform.

  **BREAKING (runtime frontend plugins):** React is shared as a Module Federation
  singleton, so the host now provides **React 19** to every runtime plugin.
  Frontend plugins built against React 18 must be rebuilt against React 19
  (`react` / `react-dom` `^19`). The scaffold templates and the host/plugin MF
  `requiredVersion` are updated to `^19`. `react` (and now `react-dom`) are pinned
  to a single version across the workspace via syncpack so the singleton can never
  skew (react and react-dom must match exactly).

  The React 19 removed-API surface was audited - the codebase used only no-arg
  `useRef()` (now `useRef<T | undefined>(undefined)`); no `ReactDOM.render`,
  legacy context, string refs, or function-component `defaultProps`. This also
  clears the `IMPORT_IS_UNDEFINED` build warnings for `React.use` /
  `React.useOptimistic` (react-router 7 feature-detection), which React 19 exports.

  The downstream `*-frontend` packages (and `@checkstack/infrastructure-common`)
  receive only the mechanical `react` dependency bump (`patch`); the framework
  packages carrying the shared-singleton change are bumped `minor`.

### Patch Changes

- 9d8961c: Fix the double-scrolling on the AI chat page (`/ai/chat`). The page sized its
  layout with a fixed `calc(100vh - 220px)` height, which overshot the available
  space when the page subtitle wrapped to two lines - so the whole page scrolled
  on top of the message list's own scroll.

  `PageLayout` gains an opt-in `fillHeight` prop that fills the viewport via a
  bounded flex height chain (established in the app shell) instead of viewport
  math; the chat page uses it so only the message list scrolls and the page itself
  never does. Normal document-flow pages are unaffected (they still scroll the
  main area as before).

- Updated dependencies [fb705df]
  - @checkstack/frontend-api@0.8.0
  - @checkstack/common@0.14.1
  - @checkstack/template-engine@0.4.2

## 1.14.0

### Minor Changes

- ed251b6: Make `@checkstack/ui`'s Monaco `CodeEditor` render in standalone `bun run dev`, and consolidate the Monaco editor Vite settings into one shared helper so they can't drift.

  - **Shared config (now in `@checkstack/ui`).** `@checkstack/ui` exports a `monacoViteConfig` helper (`@checkstack/ui/src/vite-monaco`) with the editor's Vite settings - `worker.format: "es"` and the `vscode` resolve alias (so `require("vscode")` doesn't leak into the browser). `@checkstack/ui` owns `CodeEditor` and the editor dependencies, so all three consumers now share one source: the app's `vite.config.ts`, `@checkstack/dev-server`, and `@checkstack/ui`'s own Storybook config (each previously hand-rolled its own copy).
  - **Pre-built workers (dev server).** In a standalone plugin, `@checkstack/ui` is a _pre-bundled npm dependency_, and Vite's dependency optimizer can't process the Monaco language workers it imports via `?worker&url` - the dev server used to crash (and serving `@checkstack/ui` as source instead broke the CJS/ESM interop of its other deps). The dev server now pre-builds the three Monaco workers (editor / TypeScript / JSON) into static ES-module bundles, serves them, and redirects the `?worker&url` imports to them via `resolve.alias` (which applies during pre-bundling). `@checkstack/ui` stays pre-bundled and the workers resolve, so the editor renders. Builds are content-addressed and cached under `node_modules/.cache/checkstack-dev-monaco` (concurrency-safe atomic promotion), so only the first run after a dependency change pays the build cost. React is deduped so the editor's hooks share the dev shell's React instance.

- 968c12f: Make installed (runtime) frontend plugins actually load, via Module Federation 2.0. Previously a packed external plugin's frontend could not run: the host only shared React/router with runtime plugins, and there was no working way to share the framework/UI singletons (hand-rolled import-map externalisation hit an unsolvable rolldown CJS-interop wall).

  - **Host (`@checkstack/frontend`)** now uses `@module-federation/vite` as an MF host and loads runtime plugins through the MF runtime (`registerRemotes` + `loadRemote`) instead of a raw `import()`. The shared set (react, react-dom, react-router-dom, @tanstack/react-query, @checkstack/frontend-api) is owned by the host; plugins reuse those exact instances via the share scope. The old hand-rolled vendor build + import map are removed.
  - **`@checkstack/ui`** is bundled per consumer (tree-shaken); its Theme / Toast / Performance React contexts are unified across the host and bundled-in-plugin copies via a registered (globalThis-keyed) context, so a plugin's `useTheme`/`useToast`/`usePerformance` resolve to the host's providers. The ONE exception is the Monaco / VS Code **CodeEditor**, now exposed as the `@checkstack/ui/code-editor` subpath and shared as an MF singleton: the host owns the single editor instance (and builds its `?worker&url` workers), and plugins reuse it. A plugin can now render `<CodeEditor>` (directly or via `ScriptTestPanel` / template/JSON fields) without bundling Monaco.
  - **Scaffold + pack (`@checkstack/scripts`)** build frontend plugins as MF remotes (`vite build` with the federation plugin, exposing `./plugin`, manifest enabled, DTS disabled). The CodeEditor is shared with `import: false` so the plugin is a consume-only participant - it never bundles a local fallback of the editor, keeping the heavy `@codingame/*` / `monaco-languageclient` / `vscode` subtree out of the plugin entirely (so no `vscode` alias or ES-worker config is needed in the plugin build). `plugin-pack` builds frontend packages with `NODE_ENV=production` (the MF plugin skips the remote under `NODE_ENV=test`) and ships only `dist/`. The scaffolded route now declares a `nav` entry so it appears in the sidebar.
  - **Backend (`@checkstack/backend`)** serves a plugin's MF assets under its (possibly scoped) package name (`/assets/plugins/@scope/name/*`), with correct content types, and the SPA catch-all defers those paths so the federation manifest/remoteEntry are not shadowed by `index.html`.

  Verified end-to-end by the external-plugin install E2E (scaffold → pack → install via the Plugin Manager UI → frontend + backend + co-loaded core plugins all work).

### Patch Changes

- @checkstack/common@0.14.1
- @checkstack/frontend-api@0.7.2
- @checkstack/template-engine@0.4.2

## 1.13.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/frontend-api@0.7.2
  - @checkstack/template-engine@0.4.2

## 1.13.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/frontend-api@0.7.1
  - @checkstack/template-engine@0.4.1

## 1.13.0

### Minor Changes

- 9dcc848: AI chat UX: ordered turns, readable diffs, persistent errors, auto-titles, decision acknowledgments, and a smarter topical guard.

  - Turns render as ordered parts (text / tool-call status / confirm card) in chronological order, with inline tool-error lines and a mid-turn "Thinking..." indicator, instead of one text blob plus a flat tool list. The confirm card and tool-step parts no longer vanish after a turn finishes (hydration seeds once per conversation id via `useInitOnceForKey`, so background refetches are no-ops).
  - Errors persist: in-stream provider errors are lifted into the chat hook's durable error state and shown in a dismissible banner with selectable text and a Copy button (single-line digest, full text on hover); it clears on send / open / new chat. The backend installs an `onError` handler that logs the provider's full HTTP response and returns a readable message, and normalizes the model message history (drop empty rows, merge consecutive same-role rows, strip a leading non-user row) so a single provider hiccup can no longer brick a conversation.
  - Confirm/applied card diffs render as a GitHub-style split diff (line-number gutters, per-line tint, word-level highlighting, an "Expand" pop-out). `computeFieldDiff` recurses into arrays element-wise so a single changed leaf is pinpointed instead of dumping whole serialized arrays.
  - Conversations auto-title after the first user message (cheap `generateText` reusing the turn's model, fire-and-forget, heuristic fallback). "New chat" opens immediately and reuses an empty untitled draft instead of spawning duplicates; "Delete" is a soft archive (`archived_at` on `ai_conversations`, data retained). A clean model picker always renders a `Select` of `[defaultModel, ...availableModels]` de-duplicated.
  - The assistant acknowledges a confirm-card decision (a new `decision` mode -> `streamDecision`) instead of going silent after an apply/decline; the decision note is derived server-side from the stored proposal and is ephemeral.
  - A cheap topical pre-classifier short-circuits off-topic turns with a canned refusal (fail-open, spend recorded). It marks meta/capability/greeting/how-to questions as ON_TOPIC; only clearly unrelated requests (coding help, creative writing, trivia) are refused.
  - The chat agent no longer emits duplicate proposals for one request: propose/auto-apply results carry an explicit model-facing "stop and wait" note, and a per-turn `<tool>:<argsHash>` dedupe short-circuits repeated identical mutating calls.
  - Assistant messages render through the shared `<MarkdownBlock>`: it now parses a SAFE subset of raw HTML (`rehype-raw` + `rehype-sanitize`) so native `<details>`/`<summary>` widgets render, and enables `remark-gfm` so GFM tables, strikethrough, and autolinks render (the assistant often summarizes drafts as tables).

  State and scale: the archive marker, titles, and permission mode all live in the shared `ai_conversations` table, read identically on every pod; the classifier holds no state and its spend is recorded in the shared `ai_spend` ledger. No new pod-local state.

  This is a beta minor.

- 9dcc848: Plugin-owned AI tools: every domain plugin contributes its own AI tools (chat assistant + automation AI action), and `ai-backend` is platform-only.

  Every plugin-specific AI tool is owned by the plugin whose domain it acts on, registered via that plugin's own `aiToolExtensionPoint` / `aiToolProjectionExtensionPoint` from its init - the same path an external plugin author uses. `ai-backend` no longer imports or depends on any capability plugin's `*-common`; the dependency direction is strictly plugin -> ai-platform. Pure helpers (`computeFieldDiff`, capability-summary, `ScriptContextKind`) live in `@checkstack/ai-common`.

  Tools shipped:

  - Health checks and automations: full CRUD - `healthcheck.propose` / `automation.propose` and `*.update` (`mutate`, deep-validated) and `*.delete` (`destructive`, always confirm-gated). `healthcheck.propose`'s dry-run calls the new deep `validateConfiguration` so propose-time validation matches apply-time. Assertions are validated against the collector's result schema and the canonical operator vocabulary. Capability-catalog tools (`ai.listCapabilities`, `ai.getCapabilitySchema`), script context tools (`ai.getScriptContext`, `ai.testScript`), and notify-subscriber tools (`healthcheck.notifySystemSubscribers` / `...GroupSubscribers`).
  - Catalog: `catalog.createSystem` / `updateSystem` / `createGroup` / `updateGroup` (`mutate`), `catalog.deleteSystem` / `deleteGroup` (`destructive`), membership tools (`mutate`), plus `catalog.listSystems` / `listGroups` read projections.
  - Incident: `incident.create` / `update` / `addUpdate` / `resolve` / `addLink` (`mutate`), `incident.delete` / `removeLink` (`destructive`), and `incident.get` / `incident.list` read projections.
  - Maintenance: `maintenance.create` / `update` / `addUpdate` / `close` / `addLink` (`mutate`), `maintenance.delete` / `removeLink` (`destructive`), and `maintenance.list` / `get` read projections.
  - Read projections for SLO (`slo.listObjectives`), dependency (`dependency.list`), incident (`incident.list`), healthcheck (`healthcheck.status`), and anomaly (`anomaly.explain`), each gated by the source procedure's own access rule and routed as the principal.
  - Documentation grounding: `ai.searchDocs` / `ai.getDoc` over a build-time bundled docs index (BM25-ish ranking), so the assistant grounds how-to answers in Checkstack's own docs offline.
  - URL introspection: `ai.probeUrl`, an SSRF-guarded read tool the assistant uses to inspect a real endpoint before drafting a health check. Update tools compute a before -> after field diff rendered on the confirm card (approve mode) or an "Applied" card (auto mode), so a change is never silent.

  `ai_analyze` automation action (automation-backend, with an editor connection picker + audited tool calls): runs a bounded AI agent on the run context as the automation's `runAs` service account, so it can never exceed that identity's permissions; destructive tools are never offered; mutating tools auto-apply through the service account's client. Produces an `automation.analysis` artifact downstream actions can branch on. The agent loop is exposed as a headless `aiAgentRunnerRef` service so automation-backend can drive it without depending on ai-backend.

  `notification.notifyForSubscription` is now callable by user / application principals holding `notification.send` (previously service-only). Every tool routes through the user-scoped client, so handler-side authorization is enforced exactly as a direct UI/RPC action; the resolver gate plus the propose/apply re-check at propose AND apply are the additional authority. A systemic authz regression test asserts every registered tool falls into exactly one safe authorization category.

  A new `ai_transport` enum value `automation` records the AI action's tool calls in the `ai_tool_calls` audit log. No new durable state beyond that; each tool is a thin, deterministic wrapper over an existing RPC, so every pod behaves identically.

  This is a beta minor.

- 9dcc848: Redesign the dashboard as an extensible "needs attention" overview, and normalize system state badges.

  The dashboard now surfaces ONLY systems that need attention (degraded, unhealthy, breaching/at-risk SLO, under an incident or active maintenance, anomalous, or with a dependency problem) and hides everything healthy. A compact header summarises fleet health and filters by severity; each problem renders as an elevated card with one row per issue that deep-links to where the issue originates. A calm "all clear" state shows when nothing needs attention, a live "recent activity" feed sits below, and a "View catalog" link replaces the duplicated system list.

  New platform contract `SystemSignalsSlot` (`@checkstack/catalog-common`): a headless, render-once slot where any plugin bulk-fetches and reports structured `SystemSignal[]` per system via `onSignals(sourceId, map)`. The dashboard aggregates every source agnostic to which plugins contribute; each core reliability plugin (healthcheck, incident, SLO, maintenance, anomaly, dependency) ships a filler, and third-party plugins add new per-system state the same way with no dashboard change. Signals carry an `iconName` rendered via `DynamicIcon` so the contract stays React-free. The dashboard's old summary tiles and overview sheets are removed, so it no longer depends on those plugins' packages. The group "subscribe" control moved onto the catalog browse page's group headers.

  System state badges are normalized into one icon-only `@checkstack/ui` `StatusBadge` primitive - a small tinted icon chip with the full label on hover/focus (and via `aria-label`). Each signal uses its feature's navbar icon (health = Activity, incident = AlertTriangle, SLO = Target, maintenance = Wrench, dependency = GitBranch; anomaly = ChartSpline). Badges self-sort by severity via CSS `order` (error -> warn -> info), tooltips are scoped to a named group, and in catalog browse rows the cluster moved to the right edge.

  This is a beta minor.

- 9dcc848: Surface integration connection validation errors inline, and fix blank secrets clearing stored credentials on edit.

  `@checkstack/ui` `DynamicForm` gains opt-in, backward-compatible props plus pure DOM-free helpers:

  - `showInlineErrors` (default `false`): renders a concise per-field error under each touched required field; the `onValidChange` validity boolean derives from the same per-field error map.
  - `fieldErrors`: an externally-supplied `{ [fieldPath]: message }` map (dot-joined for nested fields) for surfacing SERVER validation inline; nested paths flag their parent.
  - `keepExistingSecretFields`: in EDIT mode, lists `x-secret` keys already stored server-side - a blank input means "keep existing" and is treated as VALID (CREATE mode omits it). New exported helpers: `deriveClientFieldErrors`, `deriveServerFieldErrors`, `parseServerValidationData`, `omitKeepExistingSecrets`, `listSecretFieldKeys`. `DynamicForm` also no longer shows a required (`*`) marker on the child fields of an OPTIONAL nested object while that object is empty (e.g. the OpenAI-compatible `spendCap`); required nested objects are unchanged.

  `@checkstack/integration-backend`: connection-config validation failures attach the structured zod issues to `ORPCError.data` under a `CONFIG_VALIDATION` discriminator; the human-readable message is unchanged.

  `@checkstack/integration-frontend` `ProviderConnectionsPage`: validation failures appear inline on the offending fields (the toast remains a fallback); Create/Save stays disabled while invalid; on edit a blank `x-secret` field is treated as "keep existing" (no required error, omitted from the update so the stored secret is not cleared).

  BREAKING CHANGES: none. The new `DynamicForm` props are optional and default to previous behavior.

  This is a beta minor.

- 9dcc848: Add environments as a first-class catalog primitive, with per-environment health-check fan-out, config templating, per-environment reactive health, and script run-context exposure.

  - Catalog primitive: an environment is a sibling of groups - a named, instance-global record carrying free-form custom fields (baseUrl, region, tier, ...) that any system can belong to many-to-many. New `environments` + `systems_environments` tables, `EnvironmentSchema` + create/update schemas, `EntityService` environment CRUD and membership joins, RPC endpoints gated by a new `catalogAccess.environment` access rule, a GitOps `Environment` kind + `System.environments` extension, and frontend management (an `EnvironmentEditor`, an Environments management panel, and a per-system environment picker). The Environments card's Add/Edit/Delete affordances are gated on `catalogAccess.environment.manage`.
  - Per-environment fan-out: run identity becomes `(systemId, configurationId, environmentId)`. Runs, aggregates, and state transitions gain a nullable `environmentId`. The health-check assignment gains an `environmentIds` selector with three modes (All / Specific / None; `null` and `[]` are distinct). The queue executor resolves the effective environment set via the catalog `resolveSystemEnvironments` read and executes one isolated run per environment.
  - Config templating: a new `x-templatable` config-field marker renders a string field through the template engine at execute time, against `{ environment, check, system }`. A shared `renderTemplatableConfig` and a `renderTemplatePreview` helper (re-exported from `@checkstack/template-engine`) keep editor previews identical to the run-time render. The HTTP collector's `url`, `headers[].value`, and `body` are templatable, rendered per environment (the strategy client build moves inside the per-env loop); the `url`'s `.url()` validation moves post-render. Secrets resolve before templating; a field marked both secret and `x-templatable` is rejected at plugin load. `DynamicForm` shows a live "Preview" line, and the catalog `EnvironmentPreviewPicker` ("Preview as: <environment>") drives it in the collector editor (only when the schema has a templatable field).
  - Script run-context: `CollectorRunContext` gains an optional `environment` field (`{ id, name, fields }`, metadata only). Shell collectors receive `CHECKSTACK_ENV_ID` / `_NAME` / `CHECKSTACK_ENV_<FIELD>` vars; inline TS collectors read `globalThis.context.environment`; the editor test panel mirrors both. The env-less path is unchanged.
  - Per-environment reactive health (see BREAKING below), env-keyed read/write paths, env-qualified serialization locks, an optional `trigger.payload.environmentId`, per-environment isolation, and an `ENVIRONMENT_RESOLUTION_FAILED` signal when catalog resolution degrades to a single env-less run.

  BREAKING CHANGES: the reactive `health` entity's id-shape and cardinality change. It now encodes two views: per-environment (id `"<systemId>::<environmentId>"`) and a system rollup (id `"<systemId>"`, the worst status across environments + env-less runs). The rollup PRESERVES the pre-existing system-level contract - dashboards, status badges, and automations referencing health by `systemId` keep working without re-authoring - but the entity's contract surface changed (new id-shape, higher cardinality, new payload field), so it is flagged breaking. `getBulkHealthState` parses env-qualified ids and keys results by the original id.

  State and scale: membership and custom fields live only in catalog Postgres and are re-read every tick via the cross-plugin RPC; env-keyed health reads from shared `health_check_runs` / aggregates / transitions (compute-on-read). Every pod resolves the same effective set and the same per-environment health. No pod-local environment state.

  Also: `unwrapSchema` in `zod-config.ts` loops instead of single-pass-stripping so multi-layer wrappers (`.optional().default()`) still resolve `x-templatable` meta. The env-less `{{ environment.* }}` run notice logs at `debug` (a legitimate recurring configuration), while the post-render HTTP `.url()` check still fails a genuinely-broken empty render with a clear "Rendered URL is invalid" error.

  This is a beta minor.

- 9dcc848: Cut initial-load JS: lazy plugin contributions, a hardened lazy-by-default contribution contract, on-demand Monaco, and a lighter icon/chart load.

  - Lazy plugin route pages: each plugin's route `element` references a `React.lazy`-wrapped page rendered inside a shared `<Suspense>` boundary. Plugins still register synchronously, so nav, slots, commands, API factories, and `foreignSignals` are available on first paint. This moves ~37 route-page chunks (~600 KB) out of the entry; the entry chunk drops from ~2.4 MB to ~190 KB. Auth flow pages stay eager. The `@checkstack/scripts` scaffold template generates lazy route pages too.
  - Hardened contribution contract (BREAKING, frontend plugin contract): plugins declare contributions lazily and let the framework own code-splitting, Suspense, and per-plugin error isolation. Routes use `load: () => import("./Page").then((m) => ({ default: m.Page }))` instead of `element: <Page />` (`element` is still accepted for the rare page that must paint without a chunk fetch; provide exactly one). Slot extensions accept either an eager `component` or a lazy `load`; new `getLazyContribution` + `ExtensionComponent` exports from `@checkstack/frontend-api` render either kind. This also fixes runtime-installed plugins: `ExtensionSlot` subscribes to the plugin registry, and the API registry rebuilds when the plugin set changes (`getPlugins()` returns an immutable snapshot via `useSyncExternalStore`). A per-plugin error boundary contains a bad contribution.
  - On-demand Monaco: the `@checkstack/ui` barrel no longer pulls the `@codingame/*` / `monaco-languageclient` stack into the initial load. `CodeEditor` lazy-loads its Monaco-backed editor behind `React.lazy` + Suspense, `validateTypeScriptSources` imports the editor API via in-body `await import(...)`, and the "vscode services ready" signal moved to a Monaco-free module. The ~10 MB editor body loads only when a `CodeEditor` mounts. A `react-vendor` `manualChunks` split was added for stable vendor caching.
  - lucide-react 1.x + lighter icons/charts (BREAKING for icon consumers): lucide-react unified from three drifting ranges to `^1.17.0`. lucide v1 removed brand icons, so the GitHub/GitLab marks are vendored in `@checkstack/ui` (`GithubIcon`, `GitlabIcon`, `brandIcons`); a new `IconName` type (`LucideIconName | BrandIconName`) in `@checkstack/common` is canonical, accepted by `AuthStrategy.icon` and the card components, so data-driven brand names keep working. `DynamicIcon` no longer eagerly imports lucide's ~1600-icon map (~1 MB) - it lives in a `React.lazy` `iconRegistry` chunk fetched on first data-driven render, while statically named-imported icons tree-shake normally. The recharts-backed health-check charts (~300 KB) and the `HealthCheckSystemOverview` drawer leave the initial load.

  BREAKING CHANGES:

  - Frontend plugin contract: routes/slot contributions are lazy-by-default (`load` instead of `element`/eager elements) as described above.
  - Any external consumer importing a brand icon from `lucide-react` (e.g. `import { Github } from "lucide-react"`) must switch to the vendored `@checkstack/ui` brand icons or a custom SVG.

  This is a beta minor.

- 9dcc848: Add the auto-generated, version-pinned `@checkstack/sdk` package + codegen, and serve its types live to the in-app editor.

  - A new committed workspace package `@checkstack/sdk`, generated from the platform's source of truth by `scripts/generate-sdk.ts` (`generate:sdk` / `generate:sdk:check`): a fully-typed oRPC client (`createCheckstackClient`) over the REST surface with one `InferClient` per plugin contract, real script-authoring helpers (`@checkstack/sdk/healthcheck`, `@checkstack/sdk/integration`) whose runtime body is the same identity function the in-app runner injects, per-subpath `.d.ts` under the package `exports` map, and an editor-only ambient bundle. A `generate:sdk:check` CI guard fails when the committed SDK files drift from a fresh generation. The `@checkstack/sdk` version is stamped from `@checkstack/release` and MUST NOT appear in a changeset (a guard enforces this); the `@checkstack/release` bump here advances the release version so the generated SDK can be published later. The generated client also normalizes its base URL without a backtracking-prone regex, closing a CodeQL `js/polynomial-redos` finding.
  - Live editor type injection: a new version-keyed route `GET /api/script-packages/sdk-types/:releaseVersion` (raw handler in `@checkstack/script-packages-backend`) serves the generated SDK editor bundle with `Cache-Control: private, max-age=1y, immutable`; the pure path-build/parse module lives in `@checkstack/script-packages-common`, shared by backend and frontend. A mismatched version returns `409` so the editor refetches and never serves stale types after an upgrade. The frontend `useSdkTypeInjection` hook fetches the bundle once per session and mounts it into Monaco via `addExtraLib`. Schema-narrowed `context.config` / `context.event.payload` editor types stay local; the package-resolving module declarations come from the one published `@checkstack/sdk` source.

  BREAKING CHANGES: the script-authoring import surface moves from the bare `@checkstack/healthcheck` / `@checkstack/integration` virtual modules to the `@checkstack/sdk/healthcheck` / `@checkstack/sdk/integration` subpaths of the published `@checkstack/sdk` package. The old bare-name imports no longer resolve (an old import now errors in the editor, surfacing the migration). Existing scripts must update the module specifier:

      - import { defineHealthCheck } from "@checkstack/healthcheck";
      + import { defineHealthCheck } from "@checkstack/sdk/healthcheck";

      - import { defineIntegration } from "@checkstack/integration";
      + import { defineIntegration } from "@checkstack/sdk/integration";

  The helper names and their runtime behaviour are unchanged - only the module specifier moves. The global (no-import) helper form continues to work unchanged.

  This is a beta minor.

- 9dcc848: Guard component animations behind isLowPower, and add a shared inline Spinner.

  - `@checkstack/ui` shared components (`Tabs`, `ConfirmationModal`, `Accordion`, `CodeEditor` popout-button backdrop blur) now drop their `animate-*` / `backdrop-blur` classes when the device reports the low-power tier, matching `LoadingSpinner` / `Skeleton`. No public API change; normal-power rendering is unchanged.
  - A new shared inline `Spinner` (`@checkstack/ui`) renders a lucide `Loader2` whose `animate-spin` is gated internally behind `usePerformance().isLowPower`, so call sites inherit the low-power guard. Props: `size` (`sm`/`md`/`lg`), `className`, rest spread to the icon; decorative by default (`aria-hidden`), `role="status"` when given `aria-label`. The hand-rolled `Loader2` button/table spinners in `HealthCheckDrawer`, `HealthCheckRunsTable`, `IncidentEditor`, `IncidentUpdateForm`, `ProviderConnectionsPage`, `MaintenanceEditor`, `MaintenanceUpdateForm`, `UserChannelCard`, and `DynamicOptionsField` are migrated onto it.
  - Remaining unguarded `animate-*` / `animate-in` / blur classes across the auth, gitops, healthcheck, incident, integration, maintenance, and notification frontends are gated behind `usePerformance().isLowPower`, so effects degrade gracefully on low-power devices per the performance rule.

  Normal-power behavior is unchanged; low-power rendering drops the animations.

  This is a beta minor.

- 9dcc848: Align workspace dependency versions and migrate React Router to v7.

  BREAKING CHANGES (React Router v7): All frontend packages now depend on `react-router-dom@^7.16.0`. Previously the workspace declared four divergent ranges (`^6.20.0`, `^6.22.0`, `^7.1.1`, `^7.14.2`), which resolved both `react-router@6` and `react-router@7` into a single bundle. Everything is now unified on v7. The public imports the app uses (`BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink`, `MemoryRouter`, `useNavigate`, `useParams`, `useSearchParams`, `useLocation`) are unchanged between v6 and v7, so no source rewrites were required - but any out-of-tree plugin still on react-router v6 should upgrade to v7 (see the React Router v6 -> v7 upgrade guide) to share the host's single router instance via the import map.

  Other unified ranges (no API change): `react` -> `^18.3.1`, the `@orpc/*` family (`contract`, `server`, `client`, `tanstack-query`, `openapi`, `zod`) -> `^1.14.4`, and `better-auth` -> `^1.6.13`.

  Removed the pre-rename `@orpc/react-query` leftover from `@checkstack/frontend-api`; its `createRouterUtils` / `RouterUtils` / `ProcedureUtils` now come from `@orpc/tanstack-query` (the package already in use).

  Stale in-range runtime deps pulled up to current published versions: `hono` `^4.12.23`, `@tanstack/react-query` (+devtools) `^5.100.14`, `date-fns` `^4.4.0`, `jose` `^6.2.3`, `tar` `^7.5.16`, `semver` `^7.8.1`, `@xyflow/react` `^12.11.0`.

### Patch Changes

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/common@0.13.0
  - @checkstack/template-engine@0.4.0
  - @checkstack/frontend-api@0.7.0

## 1.12.0

### Minor Changes

- b995afb: Redesign the automation visual editor to a Home-Assistant-style collapsed-card UX.

  Every item in all three sections (actions, triggers, conditions) now renders as a compact summary row by default - icon, title, and a one-line summary derived from its config. Clicking the row opens the item's full configuration in a right-side sheet that edits the same live definition (no draft/commit step), so closing the sheet keeps the changes. The saved `definition` is unchanged - only the editor presentation - so the visual and YAML views still round-trip losslessly.

  - `@checkstack/ui` `ActionCard` gains three optional, backward-compatible props: `onOpenSheet` (turns the card into a non-expanding summary row that opens a host-supplied sheet on header click), `summary` (the compact one-line hint shown under the title), and `actions` (a typed `ActionCardMenuItem[]` rendered as a three-dot overflow menu). The new `ActionCardMenuItem` type is exported. Existing inline-expand usages are unaffected when the new props are omitted.
  - Per-card commands move into the overflow menu: Disable/Enable, a new Duplicate, and Delete. The drag grip stays on the action card header; actions keep dnd-kit reordering and the parallel id array. Triggers and conditions remain non-reorderable.
  - Duplicate clones an item with fresh, unique ids (via the existing id helpers) and inserts it directly after the original, keeping the editor's parallel id array in sync.
  - Composite actions (choose / parallel / repeat / sequence) keep nesting: a child card inside a parent's sheet opens its OWN sheet, stacking via Radix Dialog's portal + overlay.
  - Cards with validation errors auto-open their sheet and show an error badge on the collapsed row, so problems are never hidden behind a collapsed row plus a closed sheet.

- 270ef29: Add the sensing-layer editor UX (Wave 2 Phase 19) - the visual widgets for the duration-aware and structured-condition building blocks from Phases 15-18.

  - New `@checkstack/ui` components (each with a Storybook story):
    - `DurationInput` - number + unit (`seconds` / `minutes` / `hours`) picker emitting the single-unit `Duration` object the backend accepts, so it round-trips losslessly through YAML.
    - `TimeOfDayInput` - HH:MM (24h) input emitting the `"HH:mm"` string the `time` condition's `after` / `before` accept. Both are plain inputs (no animations), so no `usePerformance` gating is needed.
  - `DynamicForm`'s `FormField` gains an additive `x-duration` / `format: "duration"` branch that renders `DurationInput` for schema-driven duration configs. (Additive alongside the existing dispatch; reconciles cleanly with the parallel branch's `FormField` edits.)
  - The `ConditionEditor` kind selector gains `numeric_state` / `time` / `state` structured branches: an operator dropdown (above / below / between) + threshold for numeric, `TimeOfDayInput` + weekday toggles + timezone for time, and a status dropdown + optional `DurationInput` dwell for state. The raw-expression escape hatch is kept. Pure `kindOf` / `defaultForKind` helpers are split into a UI-free `condition-kind` module so they unit-test under bun (the UI barrel drags Monaco).
  - The trigger card gains a `for:` dwell toggle + `DurationInput` (Phase 15's schema was already round-tripping in YAML).

  Visual and YAML views stay lossless; structured conditions authored in either are editable in the other.

- b995afb: Surface inline-script type errors as automation action badges.

  Every inline `run_script` action in the automation editor is now type-checked
  against its generated `context` types continuously - including actions whose
  cards are collapsed - and any errors show up as the action card's error badge
  (and in the definition issue list), the same surface structural validation
  uses. Previously a type error was only visible as a red squiggle inside the
  open Monaco editor, so a broken script behind a collapsed card (or one
  invalidated by adding a new trigger) went unnoticed until runtime, where the
  bad property access silently read `undefined`.

  Validation runs entirely in the browser via the same standalone TypeScript
  worker the editor uses (new `validateTypeScriptSources` export on
  `@checkstack/ui`), so there is no backend round-trip. Each script is checked by
  prepending its generated `context.d.ts` to the source, which keeps the
  `context` global scoped to that one off-screen file and avoids colliding with
  any open editor. When an automation already contains scripts, a hidden editor
  boots the shared editor services on open so validation runs immediately rather
  than only after the first script card is expanded.

  This covers the automation currently open in the editor. Scripts in other
  automations, or definitions authored via YAML/API, are not type-checked here -
  that platform-wide coverage remains future work for a backend typecheck.

  Also: action cards no longer auto-open their detail sheet when they have
  validation issues; issues now surface only as the card badge, so multiple
  flagged actions no longer pop several sheets open at once.

- b995afb: Improve the automation Run Script secret → env mapping editor and script IntelliSense.

  - **Searchable secret picker with existence validation.** The secret → env mapping editor (`SecretEnvEditor`) now uses a searchable, keyboard-navigable combobox (modeled on `VariablePicker` / `PackageNameCombobox`, `isLowPower`-aware) populated from the secrets plugin's `listSecretNames`, replacing the plain `<input>` + `<datalist>`. A free-typed name still round-trips (a secret may be created later). When a row references a name that the loaded list does not contain, the row shows a non-blocking warning (red border + message); save is not prevented. The existence check lives in a pure, unit-tested `unknownSecretNames` helper.
  - **Clearer field description.** The `secretEnv` field descriptions on the `run_script` / `run_shell` actions no longer show the stored `${{ secrets.NAME }}` template (which is confusing in a UI that takes a bare name); they now describe the actual UI behavior and how the value is injected (`process.env.<ENV_NAME>` / `$<ENV_NAME>`) and masked.
  - **`process.env.<ENV_NAME>` autocomplete.** Declared `secretEnv` env-var names now autocomplete under `process.env.` in the Run Script (TypeScript) Monaco editor and are typed `string`, via an ambient `NodeJS.ProcessEnv` augmentation merged into the editor type definitions. New pure, unit-tested generators `generateSecretEnvTypes` and `secretEnvEnvNames` (exported from `@checkstack/automation-frontend`) drive this; the augmentation coexists with `@types/node`'s existing index signature.
  - **Shared combobox-interaction helper.** The "opens-then-immediately-closes" popover guard (`comboboxAnchorProps` / `isAnchorInteraction`) is promoted from `@checkstack/script-packages-frontend` into `@checkstack/ui` so the new secret picker and the existing package/version comboboxes share one implementation; the package comboboxes now import it from `@checkstack/ui` and the local copy is removed.

- b995afb: Add an "expand to overlay" popout to the shared `CodeEditor` so big scripts (shell / TypeScript / JavaScript) can be edited comfortably in a large full-screen overlay.

  Every consumer of `CodeEditor` (automation Run Script, healthcheck collectors, etc.) now gets a subtle "Expand editor" affordance (a `Maximize2` icon button) in the editor's top-right corner. Clicking it opens the shared `Dialog` at `size="full"` containing a large editor that fills the dialog.

  - The overlay editor is a second `TypefoxEditor` instance bound to the SAME `value` / `onChange` and all the same completion props (`typeDefinitions`, `templateProperties`, `shellEnvVars`, `markers`, `acquireTypes`, `acquireResetKey`, `importablePackages`, `language`, `readOnly`, `placeholder`), so IntelliSense / ATA / import-name / shell-var completion all work in the overlay exactly as inline. Both editors are controlled on the same value, so edits stay in sync and closing the dialog keeps them.
  - The overlay editor only MOUNTS while the dialog is open (lazy), so there is no second Monaco instance cost when closed. It uses a distinct `${id}-popout` model id so the two Monaco models don't fight over the same URI.
  - New opt-in `TypefoxEditor` prop `fillHeight`: when true the editor container uses `height: 100%` (with `minHeight` as a floor) instead of a fixed px height, so it fills the tall flex dialog body and Monaco's `automaticLayout` resizes to fit. Inline behaviour is unchanged when `fillHeight` is absent/false.
  - `CodeEditorProps` gains two additive optional props: `allowPopout` (default `true`; set `false` to hide the affordance) and `title` (override the overlay dialog title, which otherwise derives from `language`, e.g. "Edit script - TypeScript").
  - `TypefoxEditor` is now properly controlled: external `value` changes are applied to the live model (guarded by an equality check so a user's own edit is a no-op and there's no loop). This is what keeps the inline and popout editors in sync — editing one updates the other — and also fixes external resets (YAML→Visual, loaded definitions) reflecting in the editor.
  - `DialogContent`'s inner content wrapper gains `min-h-0 flex-1` so it fills the height when a consumer makes `DialogContent` a tall flex column (e.g. the popout body). Inert for the default non-flex dialog, so existing dialogs are unaffected.

  The `Dialog` already degrades its own animations under `usePerformance` / `isLowPower`; the popout button adds no heavy effects.

- b995afb: Suggest Node and Bun built-in modules in script-editor import-name completion.

  The import-specifier completion now also offers the always-available runtime built-ins (`node:fs`, bare `fs`, `bun`, `bun:test`, `node:crypto`, ...) alongside the installed allowlist packages. These are importable in the script sandbox regardless of the allowlist (the sandbox is a Bun subprocess, which provides Node's builtins plus its own `bun:` modules), and their types are already loaded ambiently, so completing one needs no lazy acquisition.

  - The built-in name list is DERIVED authoritatively at build time from the same bundled `@types/node` + `bun-types` declarations the editor injects: every importable built-in is a top-level `declare module "<spec>"`, so the generator (`scripts/generate-stdlib-types.ts`) now also parses those names (via the new pure `extractBuiltinModuleSpecifiers`) and emits `generated/builtin-modules.json`. No hand-maintained list - it auto-updates whenever the bundled types are regenerated. Wildcard / asset-glob ambient shims (names containing a star, e.g. asset globs or a `bun.lock` path glob) are filtered out.
  - The completion provider merges built-ins with the injected installed packages (deduped + sorted via the pure `mergeImportCompletionEntries`), labelling each via `detail` ("Node.js" / "Bun built-in" / "installed package"). Built-ins appear even when the allowlist is empty; the provider still only fires inside an import-string position and coexists with the TS worker's own completions.

  The existing node/bun stdlib TYPE hosting is unchanged (still injected from the separately code-split `stdlib-types.json` asset), so global completions (`process.*`, `Buffer`, ...) and member completions (`import * as fs from "node:fs"`) are unaffected. New pure helpers are fully unit-tested; the Monaco glue is untested per the no-DOM rule.

- 270ef29: Add in-UI script testing for automation `run_script` / `run_shell` actions.

  A new `testScript` RPC runs a TypeScript or shell script against an
  editable, auto-seeded sample context using the same sandboxed runner the
  real action uses, so operators can test scripts directly in the editor
  without dispatching a whole automation. Surfaces beneath any script field
  flagged `x-script-testable` via the new `ScriptTestPanel` /
  `ContextSampleEditor` components in `@checkstack/ui` and the
  `scriptTestRenderer` prop threaded through `DynamicForm`.

  - `@checkstack/automation-common`: adds the `testScript` contract +
    `ScriptTest*` schemas (gated by `automation.manage`).
  - `@checkstack/automation-backend`: implements `testScript` reusing the
    shared ESM / shell runners; central-only, time-bounded.
  - `@checkstack/backend-api`: new `x-script-testable` config-schema
    metadata propagated to the frontend JSON Schema.
  - `@checkstack/ui`: new `ScriptTestPanel` + `ContextSampleEditor`
    components and a `scriptTestRenderer` prop on `DynamicForm`.
  - `@checkstack/automation-frontend`: wires the test panel into the action
    editor.
  - `@checkstack/integration-script-backend`: marks the `run_script` /
    `run_shell` script fields as testable.

- b995afb: Autocomplete the import specifier itself in script editors.

  Lazy type acquisition only loads a package's types once its name is already in the buffer, so while you were still typing the import specifier (`import {} from "lod"`) there were no suggestions - the lazy-ATA catch-22. Script editors now suggest installed package names directly in import-specifier position; selecting one (e.g. `lodash`) inserts the name, and the existing ATA loop then loads its `@types/lodash` closure so members complete.

  - `@checkstack/ui`: `CodeEditor`/`TypefoxEditor` gained an injected `importablePackages?: string[]` prop and a dedicated Monaco completion provider (registered once per `typescript`/`javascript` language, scoped to the editor's model, disposed on unmount). It fires ONLY when the cursor is inside an import/require module-specifier string - detected by a new pure, unit-tested helper `importSpecifierCompletionContext(lineUpToCursor)` that handles `from "…"`, bare `import "…"`, `require("…")`, and dynamic `import("…")`, returns the partial specifier + the replace range, and returns null once the string is closed or outside an import. Items are `kind: Module`, insert the bare name without touching the quotes, and coexist with (do not replace) the TS worker's own completions. Trigger characters: `"`, `'`, and `/` (for scoped subpaths); manual invoke (Ctrl+Space) also works. A new pure helper `importablePackageNames` filters a raw manifest name list (excludes `@types/*`, dedupes, sorts).
  - `@checkstack/script-packages-frontend`: `useScriptPackageTypeAcquisition()` now also returns `importablePackages`, derived from the installed manifest (what is actually resolvable at runtime) with `@types/*` companions excluded - you import `lodash`, never `@types/lodash` (the `@types` package still backs the closure types).
  - `@checkstack/automation-frontend` / `@checkstack/healthcheck-frontend`: pass `importablePackages` into `DynamicForm` alongside the existing `acquireTypes` wiring, so both the Run Script action editor and healthcheck collector editors get import-name completion.

  The completion list is plugin-agnostic in `@checkstack/ui` (the names are injected); it never fires outside import-string positions, so normal completions are unaffected.

- b995afb: Fix package IntelliSense in script editors: lazy Automatic Type Acquisition (ATA) with proper `@types/*` resolution.

  Script editors (automation "Run Script (TypeScript)" and healthcheck collectors) now provide real autocomplete for installed npm packages. Importing a package whose types live in DefinitelyTyped - e.g. `import { debounce } from "lodash"` (lodash ships no own types; `@types/lodash` does) - now yields member completions. Previously no package completions appeared at all.

  Root cause: the old rollup wrapped each package's raw, multi-file `.d.ts` (with `export =`, `export as namespace`, and triple-slash `/// <reference path>` chains) inside a single `declare module "<name>" { ... }`, which the TypeScript worker silently rejected, and it truncated large type sets (lodash is ~866 KB across ~700 files) at a 256 KB cap.

  The fix registers the REAL declaration files at their `node_modules/...` virtual paths and lets TypeScript's own NodeJs + `@types` resolution do the work:

  - `@checkstack/script-packages-backend`: replaced `rollupPackageTypes` with a tree-driven closure extractor (`resolvePackageTypeClosure`). Given a bare specifier, it resolves against the materialized tree - own types via `package.json` `types`/`typings`/`exports` (bundled-types packages like `zod`/`dayjs`), the `@types/<mangled>` companion when it exists (`lodash` -> `@types/lodash`, scoped `@babel/core` -> `@types/babel__core`), or both, or neither (graceful empty, never a throw). It follows `/// <reference path|types>` and relative imports, includes each package's `package.json`, leaves every file UNWRAPPED, and surfaces a `truncated` flag instead of silently capping. Served from a new raw, HTTP-cacheable route `GET /api/script-packages/types/:lockfileHash/:specifier` (`Cache-Control: private, max-age=1y, immutable`), auth-gated by `script-packages.read`.
  - `@checkstack/script-packages-common`: **BREAKING** - replaced the `listPackageTypes` RPC procedure and `PackageTypesSchema { name, version, dts }` with `PackageTypeClosureSchema` (a `{ path, content }` file-map plus `hasOwnTypes`/`hasAtTypes`/`notFound`/`truncated`) served over the cacheable HTTP route. Added a shared `buildTypeAcquisitionPath`/`parseTypeAcquisitionPath` path contract.
  - `@checkstack/ui`: `CodeEditor`/`TypefoxEditor` gained an injected `acquireTypes` resolver + `acquireResetKey`. On debounced buffer change it parses bare `import`/`require` specifiers (pure, unit-tested) and lazily fetches + registers each NEW package's closure via `addExtraLib` at `file:///node_modules/...`, deduped by a shared acquired-set that resets when the install hash changes. Compiler options set `moduleResolution: NodeJs`, `baseUrl: "file:///"`, and `typeRoots` so a bare import resolves to its `@types` companion. The `context` ambient global keeps working unchanged.
  - `@checkstack/script-packages-frontend`: replaced the old `useScriptPackageTypes` (which concatenated the broken `dts`) with `useScriptPackageTypeAcquisition()`, returning the `acquireTypes` resolver (targets the cacheable route, zod-validates the response) and the current `lockfileHash` as `acquireResetKey`.
  - `@checkstack/automation-frontend` / `@checkstack/healthcheck-frontend`: wired the resolver into the Run Script and collector editors.

  State & scale: the type closure is derived on read from the materialized package tree (no new durable state). The editor's acquired-set is pod-local UI bookkeeping; the route is keyed by the cluster-wide `lockfileHash`, so the browser HTTP cache is correct across pods and only refetches after a new install changes the hash.

- b995afb: Fix the automation Run Script action's `secretEnv` (secret → env mapping) test wiring and tolerate bare secret names.

  - `@checkstack/ui` `ScriptTestPanel` now accepts the script field's declared `secretEnv` and renders an optional per-secret test-override input. The `ScriptTestRenderer` callback (DynamicForm) receives the SIBLING `x-secret-env` mapping value, located by annotation (not by field name), so a testable script field forwards it to the panel. Previously the test path never sent `secretEnv`, so `buildTestSecretEnv` got `undefined` and `process.env.<env>` was undefined in an in-UI test. Now an override-less test injects `__SECRET_<NAME>__` placeholders, and any operator override is masked from the output. Real secret values are still NEVER resolved in the test path.
  - `@checkstack/automation-frontend` forwards the action's `secretEnv` and the collected overrides to `testScript`.
  - `@checkstack/secrets-common`: the `secretEnv` mapping VALUE now accepts EITHER a `${{ secrets.NAME }}` template OR a bare secret name, normalizing a bare name to the canonical `${{ secrets.NAME }}` template on parse. This is a forgiving / NARROWING input change (more inputs accepted; stored/output form is unchanged and still the template), not a breaking change. Existing data and YAML shorthand like `secretEnv: { secret: SECRET }` now pass config validation instead of failing with "Must contain a ${{ secrets.NAME }} reference". Partial inline interpolation (e.g. `u:${{ secrets.pw }}@host`) keeps working unchanged; values that are neither a secret reference nor a valid secret name are still rejected.
  - `@checkstack/ui` `parseSecretName` tolerates a legacy bare secret name for display so the picker shows the same name for both the template and the bare form.

  The healthcheck collector test panel was checked: its config has no `x-secret-env` field, so it needed no secret wiring (only the `onRun` signature change, which is backward compatible).

- 270ef29: Secrets platform Phase 2: secret -> env-var mapping with central resolve, inject, and mask.

  - Script consumers declare a least-privilege `secretEnv` allowlist
    (`{ ENV_NAME: "${{ secrets.NAME }}" }`). The automation `run_script` /
    `run_shell` actions resolve ONLY the declared secrets via
    `secretResolverRef.resolveForRun`, inject them into the runner env for
    that run (memory-only; the ESM runner gained a per-run `env` option), and
    mask their values out of stdout/stderr/result/error via the run-scoped
    masking context. A missing required secret fails the run clearly. No
    ambient secret access.
  - Test panel: `testScript` / `testCollectorScript` inject named
    `__SECRET_<NAME>__` placeholders by default, or user-supplied per-secret
    overrides; real production values are never resolved in the test path,
    and overrides are masked out of the result.
  - Healthcheck collectors carry the `secretEnv` field for authoring +
    the test panel; runtime injection on satellites lands in Phase 3.
  - Editor UX: a new `@checkstack/ui` `SecretEnvEditor` renders `x-secret-env`
    record fields with `${{ secrets.* }}` name autocomplete (from
    `listSecretNames`), wired into the automation action editor and the
    healthcheck collector editor. New `withConfigMeta` helper +
    `x-secret-env` config-meta key in `@checkstack/backend-api`.

- b995afb: fix(ui): make Popover/combobox lists scrollable inside a Sheet or Dialog

  A `Popover` (and the comboboxes built on it, e.g. the automation trigger Event
  picker, the secret-name picker, the package picker) portals its content to
  `document.body`. When opened inside a modal `Sheet`/`Dialog`, the dialog's
  `react-remove-scroll` scroll-lock blocked wheel/touch scrolling on that
  body-portaled content, so a long list's `overflow-y-auto` could not scroll.

  `SheetContent` and `DialogContent` now publish their content element through a
  `PortalContainerContext`, and `PopoverContent` portals INTO it when present.
  That keeps the popover inside the dialog's allowed-scroll subtree, so its lists
  scroll again. Radix positions popovers with `position: fixed`, so placement and
  clipping are unaffected; outside a Sheet/Dialog the popover still portals to
  `body` as before.

- 270ef29: Collapse `ScriptTestPanel` behind a compact disclosure by default.

  The inline script-test panel previously expanded its sample-context editor and results under every testable script field. It now defaults to collapsed: a compact "Test script" affordance shows, and the panel expands on demand. Running a test still auto-expands the results, and the last run's outcome surfaces as a badge while collapsed. A new `defaultOpen` prop opts back into the always-expanded behaviour.

## 1.11.0

### Minor Changes

- 41c77f4: feat(automation): deep + live definition validation surfaces invalid values, keys and ids — marked inline

  Previously `validateDefinition` only checked the structural shape via
  `AutomationDefinitionSchema`, where an action's `config` is typed as
  `z.record(z.unknown())`. So a bad config value (e.g. `level:
debugthisiswrong` on `automation.log`) passed validation, and switching
  to the visual editor just showed an empty dropdown with no explanation.

  **Backend — deep validation.** New `collectDefinitionIssues` walker
  validates the whole definition semantically, not just structurally:

  - unknown trigger `event` / action `action` ids,
  - each provider action's `config` against the registered action's own
    schema (wrong enum value, missing required field, wrong type),
  - each trigger's `config` against the trigger's `configSchema`,
  - **unknown / typo'd config keys** — object configs are validated in
    strict mode, so `levle: "info"` is reported rather than silently
    stripped,
  - recurses through `choose` / `parallel` / `repeat` / `sequence` so
    nested action configs are covered too.

  Issues come back with a dot-joinable `path` (e.g.
  `actions.0.config.level`, `triggers.1.event`). The `validateDefinition`
  RPC now returns these.

  **Frontend — live + inline.** The automation editor re-validates on
  every edit (debounced ~400ms) in BOTH tabs, and marks the offending
  content in place rather than in a separate alert panel:

  - **YAML tab** — issues (and YAML syntax errors) are squiggled at the
    exact node. `@checkstack/ui`'s `CodeEditor` gained a `markers` prop;
    the editor maps each issue's `path` onto the YAML document's node
    range via a new `computeYamlMarkers` helper (walking up to the
    nearest existing ancestor when a key is absent, e.g. a missing
    required field).
  - **Visual tab** — the specific card carrying an issue is marked: a
    destructive border + warning icon + the field-level messages. A
    `ValidationProvider` context partitions issues by owner (action card
    / trigger card / condition / top-level) using the action-node path
    grammar, so a nested action's config error attaches to the nested
    card, and a `choose`'s own `when` error attaches to the choose card.
    `ActionCard` gained an `errors` prop. So importing YAML with a bad
    value (the empty-dropdown case) now visibly flags the card instead of
    being silent.

  The big error alert is gone; the only residual panel is a slim fallback
  for the rare top-level issue that can't attach to any card.

  Note: strict config validation means an action whose config schema
  intentionally allowed extra keys would now flag them; action configs
  across the platform declare all their fields, so this only catches
  genuine typos.

- 41c77f4: fix(automation): editor UI fixes — action-config autocomplete, popup edge clamping + scroll, de-misleading action icon

  Four fixes to the automation editor's visual mode:

  - **Template autocomplete on action config fields.** A provider
    action's config form (e.g. `automation.log`'s `message`) rendered
    plain string fields with no `{{ … }}` autocomplete — only the
    condition/expression fields had it. `DynamicForm` gains a
    `templateCompletionProvider` prop; when supplied, default single-line
    string fields render a `TemplateValueInput` wired to it instead of a
    bare `Input`. The automation editor passes the staged template-mode
    provider, so config fields now get the same field / comparator / value
    / filter completion as conditions. Other `DynamicForm` consumers are
    unaffected (the prop is opt-in; without it string fields stay plain).

  - **Autocomplete popup no longer overflows the window.** The popup is
    now edge-aware: it flips above the input when there isn't room below,
    anchors to the input's right edge when a left-anchored popup would
    spill past the right edge, and caps its height to the available space
    (the list scrolls within it). The placement decision is extracted into
    a pure, unit-tested `computePopupPlacement` helper.

  - **Keyboard navigation scrolls the popup.** Arrowing through a list
    taller than the popup now scrolls the highlighted row into view
    (`scrollIntoView({ block: "nearest" })`) instead of leaving the
    selection off-screen.

  - **Action card icon no longer looks like a run button.** The "action"
    kind used a `Play` triangle, which reads as a test/run control but
    actually sits inside the card's expand toggle (so clicking it just
    collapsed the card). Swapped to `Zap`, the conventional
    automation-action glyph, which carries no "click to run" affordance.

  - **Inline-script actions get their typed runtime context.** The Monaco
    editor for `Run Script (TypeScript)` was falling back to an untyped
    default context because the editor never received type definitions.
    `useVariableScope` now also returns the `declare const context: …`
    declarations from `generateAutomationContextTypes` (already built, but
    never wired), and the provider action body forwards them to
    `DynamicForm` so `context.trigger.payload` is typed as the discriminated
    union over the automation's subscribed triggers, with
    `context.artifacts` / `context.var` / `context.repeat` in scope at the
    action's position. Shell scripts get their context the same way every
    other config string does: `{{ … }}` templates are expanded by the
    dispatch engine (`renderValue`) before the script runs, with the same
    field autocomplete as other template fields.

- 41c77f4: feat(automation): native per-editor context for script actions (typed `context` for TS, `$ENV` for shell)

  Script action editors had a confusing dual system: the TypeScript editor
  type-checked `{{ }}` template text as code (so `{{ artifact.x }}` errored
  with "Cannot find name"), and the runtime never actually populated the
  `context` object. This standardises on a single, native context-access
  mechanism per editor kind.

  **Run scope reaches actions.** `ActionExecutionContext` gains a `scope`
  (`{ trigger, artifacts, vars, repeat? }`), populated by the dispatch
  engine from the same scope it already uses for `{{ }}` rendering. Actions
  that need broad context (the script actions) read from it instead of
  having to declare every artifact type in `consumes`. Additive and
  optional, so existing actions are unaffected.

  **TypeScript / JavaScript → typed `context`.** `run_script` now builds
  `context` from the run scope, so `context.trigger.payload`,
  `context.artifacts`, `context.var`, `context.repeat`, and
  `context.automation` are populated at run time (previously
  `context.trigger` was always empty). The editor types match via
  `generateAutomationContextTypes`.

  **Shell → `$CHECKSTACK_*` env vars.** `run_shell` flattens the run scope
  into environment variables (e.g. `$CHECKSTACK_TRIGGER_PAYLOAD_TITLE`,
  `$CHECKSTACK_ARTIFACT_INTEGRATION_JIRA_ISSUE_ISSUEKEY`). Arrays become a
  single newline-separated var (iterate with `while IFS= read -r x; do …;
done <<< "$VAR"`). Every value is a plain string — no JSON blob, since
  the container has no `jq` to parse one. A shared `toShellEnvKey`
  helper (in `@checkstack/automation-common`) derives the names so the
  shell editor's `$` autocomplete lists exactly what the runtime injects.

  **One syntax per field kind (editor + runtime).** `MultiTypeEditorField`
  no longer offers `{{ }}` autocomplete in `typescript` / `javascript` /
  `shell` editors, and the dispatch engine no longer template-renders
  native-code config fields (those whose `x-editor-types` is a code type) —
  so `{{ }}` can't be used in a script by accident. Text / markup editors
  (`raw`, `json`, `yaml`, `xml`, `markdown`, `formdata`) and plain string
  fields keep `{{ }}` as before. Because both the automation and
  health-check editors share `MultiTypeEditorField`, they behave
  identically.

  **Script-editor IntelliSense polish.** The code editors got a few
  ergonomic fixes so the typed context is actually usable: the suggestion
  **details panel auto-opens** (so long completion names are legible
  on-focus, not hidden behind the chevron); word-based keyword noise is
  disabled in favour of language-service + provider completions; and a
  TS/JS completion provider makes `context.artifacts.` list the in-scope
  artifact ids and **auto-convert the dot to bracket notation** —
  `context.artifacts["integration-jira.issue"]` — since those ids aren't
  valid identifiers. (Driven by a new opt-in `dottedKeyCompletions` prop on
  the editor / `DynamicForm`.)

  **BREAKING (beta):** `{{ }}` interpolation inside a script action's
  `script` field (shell or TypeScript) is no longer expanded at run time —
  read run data via the typed `context` object (TS) or `$CHECKSTACK_*` env
  vars (shell) instead. Non-script config fields are unchanged.

  Also fixes: switching a provider action in the visual editor now resets
  its config, so the validator no longer reports the previous action's keys
  as unrecognised.

- 41c77f4: feat(automation): Phase 11 — editor primitives + context type generation

  Lays the UI + type-generation groundwork for Phase 12's visual automation
  editor. Every primitive reuses the existing Monaco wrapper / template
  engine / `jsonSchemaToTypeScript` helper rather than building parallel
  infrastructure.

  **`@checkstack/automation-common` — `resolveVariableScope`**

  Pure walker that returns the in-scope `{{ … }}` paths at a given action
  position. Conservative scoping rules: linear-upstream variables /
  artifacts only (no leaking across `choose` / `parallel` / `repeat`
  branches), `repeat.index` / `repeat.item` exposed only inside a `repeat`,
  and trigger.payload modelled as a **discriminated union over
  `trigger.event`** — every payload field surfaces; ones that come from a
  subset of subscribed triggers carry a `conditionalOnTriggers` annotation
  so the picker can render an "Only when …" hint. Earlier draft used
  schema-intersection; switched to discriminated unions per review
  feedback so Monaco can narrow correctly inside event-gated branches.

  **Condition-aware narrowing.** When the path descends through a
  `choose-when`, the resolver parses the branch's `when:` expression and
  statically pins `trigger.event` to the set the condition allows —
  patterns covered are `trigger.event == "X"` (either operand order),
  `trigger.event != "X"`, `||`/`&&` of those, and `{ and: [...] }` /
  `{ or: [...] }` combinators. So an action inside
  `when: 'trigger.event == "incident.created"'` sees only the
  `incident.created` variant in scope, the `conditionalOnTriggers`
  annotation disappears, and other-trigger fields drop out entirely.
  Nested choose branches compound (intersection). Anything outside the
  covered patterns falls back to the full union — better to show every
  field than guess wrong.

  **`@checkstack/template-engine`**

  The expression AST (`Expr`, `BinaryExpr`, `MemberExpr`, etc.) is now a
  public export — the resolver's condition-narrowing walker needs to
  inspect parsed condition trees. `ParsedCondition.root` is tightened
  from `unknown` to `Expr` so consumers don't need to cast.

  **`@checkstack/automation-frontend` — `generateAutomationContextTypes`**

  Consumes `resolveVariableScope`'s output + the trigger / artifact
  registries and emits the `declare const context: { … }` TS declaration
  that `integration-script.run_script`'s Monaco editor injects via
  `addExtraLib`. The emitted shape:

  ```ts
  type AutomationTrigger =
    | { event: "incident.created"; payload: { … } }
    | { event: "incident.resolved"; payload: { … } };

  declare const context: {
    trigger: AutomationTrigger;
    artifacts: { "jira.issue"?: { key: string; … }; … };
    var: { foo?: string; … };
    repeat: { index: number; item: unknown };  // only when inside a repeat
  };
  ```

  `jsonSchemaToTypeScript` from `@checkstack/ui` is reused via a deep
  import (rather than the barrel) so the bun test runner doesn't try to
  load Monaco's Vite-only `?worker` modules during unit tests.

  **`@checkstack/ui` — new editor primitives**

  - `TemplateValueInput` — single-line `{{ }}` autocomplete input.
    Extracted from `DynamicForm/KeyValueEditor`'s previously-private
    `TemplateInput` so other editor surfaces can share it without
    rebuilding the picker UX. `KeyValueEditor` is now a one-line
    delegation; `detectTemplateContext` is also exported.
  - `VariablePicker` — hierarchical popover for the explicit "fx" /
    "Insert variable" workflow. Renders a filterable tree of
    `VariableNode`s with type chips and `Only when …` hints sourced from
    the resolver's `conditionalOnTriggers`. Defaults to a small "fx" pill
    trigger; callers can pass a custom one.
  - `TemplateInput` — high-level mode switcher: `text` mode delegates to
    `TemplateValueInput`, all other modes (`code` / `bash` / `json` /
    `yaml`) delegate to `CodeEditor` with the matching language so the
    action editor can swap widgets purely from the action's
    `x-editor-types` annotation without touching the consuming code.
  - `TemplateInputToggle` — the small "fx" pill that flips a typed input
    (number / select / date / …) into template mode and back. Auto-infers
    template mode when the saved value already starts with `{{`, so
    round-tripping a previously-templated automation works out of the
    box. Render-prop API for the typed editor so consumers keep control
    over their own input shape.
  - `ActionCard` — collapsible card that hosts a single action in the
    visual editor. Decoupled from `DynamicForm` so container blocks
    (`ChooseBlock` / `ParallelBlock` / `RepeatBlock` in Phase 12) can use
    it as a structural shell over their own children. Toggle / delete /
    drag handle are conditionally rendered on their callback's presence.

  Storybook stories shipped for each of the new primitives.

  **`@checkstack/integration-script-backend`**

  `ScriptContext` docstring and the `scriptRunConfigSchema.script` field
  description now point at `generateAutomationContextTypes` so the Phase
  12 editor wiring is unambiguous — the runtime payload type stays
  `Record<string, unknown>` (the runner can't know the trigger schema),
  but the **editor** narrows it per-automation from the subscribed
  triggers' payload schemas.

- 4832e33: fix(automation): insert runtime-parseable `templateRef` from editor autocomplete + variable picker, with array indexing

  The automation editor's `{{ }}` autocomplete and the `fx` variable picker
  previously inserted the canonical dotted path (e.g.
  `artifact.integration-jira.issue.issueKey`), which the template engine
  cannot parse when an artifact id contains dots or hyphens, and which used
  the singular `artifact`/`var` namespaces the runtime template context does
  not expose. They now insert the runtime-parseable `templateRef` form -
  plural top-level namespace (`artifacts`/`variables`) plus bracket notation
  for non-identifier segments, e.g. `artifacts["integration-jira.issue"].issueKey`.

  - `@checkstack/automation-common`: `VariableEntry` gains `templateRef`
    (runtime-parseable insertion form) and `referenceable`, alongside the
    unchanged canonical `path`. New exported helpers `isTemplateIdentifier`,
    `appendTemplateSegment`, and `appendArrayIndex` build the form. Scope
    derivation now descends into `array` schemas, offering both the whole
    array and a representative element subtree (`tags[0]`, `comments[0].author`,
    nested `matrix[0][0]`).
  - `CompletionField` / `TemplateProperty` / `VariableNode` carry a
    `templateRef` alongside the canonical `path`.
  - The staged completion provider's field label, filter/match, insert text,
    and value-stage field lookup all operate in `templateRef` space. The
    expression tokenizer now emits bracket tokens and reconstructs the full
    `foo["bar"].baz` / `foo["bar"].list[0]` access chain (normalising single
    quotes to the stored double-quoted form, and supporting bare numeric array
    indices) so value-stage enum suggestions resolve for bracket-notation and
    indexed fields.
  - `VariablePicker` and the `DynamicForm` template inserters write the
    `templateRef` (falling back to `path` when absent).
  - Shell-env (`$CHECKSTACK_*`) name derivation deliberately keeps using the
    canonical dotted `path`, so the suggested env names stay byte-identical
    to the backend's path-based injection. Script-context type generation is
    unchanged.
  - `@checkstack/integration-script-backend`: shell-script actions now also
    expose array elements as indexed `$CHECKSTACK_*_<i>` env vars (and
    `$CHECKSTACK_*_<i>_<field>` for object elements), alongside the existing
    whole-array newline-joined var, so the runtime injects exactly the
    array-element names the editor now suggests.

- 35bc682: feat(healthcheck): expose check + system run-context to script collectors

  Script health checks can now read which check and system a run is for.
  Previously shell scripts got only a curated env whitelist and inline
  scripts only `context.config`, so a script had no built-in way to know
  its own check name or the system it was checking.

  - `@checkstack/backend-api`: new `CollectorRunContext` type
    (`{ check: { id, name, intervalSeconds }, system: { id, name } }`) and
    an optional `runContext` param on `CollectorStrategy.execute`. Optional,
    so existing collector implementations are unaffected.
  - Shell-script collector: injects reserved `CHECKSTACK_CHECK_ID`,
    `CHECKSTACK_CHECK_NAME`, `CHECKSTACK_CHECK_INTERVAL_SECONDS`,
    `CHECKSTACK_SYSTEM_ID`, `CHECKSTACK_SYSTEM_NAME` env vars (user-supplied
    `env` still wins on collision).
  - Inline-script collector: exposes `context.check` and `context.system`
    alongside `context.config`; the inline-script editor now types them for
    autocomplete.
  - Shell editors (health-check collectors and automation shell actions) now
    also suggest the user's own `env` (JSON) keys as `$NAME` completions, via
    the new exported `customShellEnvVars` helper. Keys that aren't valid shell
    identifiers are omitted.
  - Fix: the Typefox `CodeEditor` captured a stale `onChange` at editor start,
    so editing one `DynamicForm` field reverted sibling fields changed since
    mount (e.g. typing in a shell `script` field wiped an unsaved `env` value,
    or deleted a sibling automation action added after mount). The change
    handler now routes through a ref to the current `onChange`.
  - Fix: focusing a JSON editor threw "LanguageStatusService.addStatus is not
    supported" because the standalone service set omitted `ILanguageStatusService`.
    That one service is now registered via `serviceOverrides`.
  - Fix: the automation trigger card nested a `<Badge>` (a `<div>`) inside a
    `<p>`, producing a `validateDOMNesting` warning. Switched the wrapper to a
    `<div>`.
  - Local runs (`queue-executor`) and satellite runs both populate the
    context. `SatelliteAssignment` (and the `getAssignmentsForSatellite`
    RPC output) gained optional `configName` / `systemName` so the metadata
    reaches satellite-side execution; `HealthCheckService` resolves the
    system name via the catalog client.

  BREAKING CHANGE: `createHealthCheckRouter` now requires a `catalogClient`
  option (used to resolve system names for satellite assignments). Update
  call sites to pass the catalog RPC client.

- c39ee69: Replace the Monaco-based `CodeEditor` with `@typefox/monaco-editor-react`, backed
  by the standalone VS Code language services (no SharedArrayBuffer / cross-origin
  isolation required). The `CodeEditor` public API is unchanged except for the
  breaking note below; existing consumers keep working.

  What this improves:

  - Typed `context` IntelliSense is reliable (no more `addExtraLib` timing race).
  - JSON / YAML / XML editors gain template-aware structural validation: the
    content is validated as the JSON/YAML/XML it renders to, so `{{ }}` templates
    are tolerated in any position (including unquoted, e.g. a numeric value) while
    genuine structural errors are still flagged.
  - JSON uses the real VS Code JSON language service (proper highlighting +
    completion).
  - Template `{{ }}` completion, shell `$env` completion, and external validation
    markers are preserved.

  > [!IMPORTANT]
  > BREAKING (beta): the `dottedKeyCompletions` prop is removed from `CodeEditor`
  > (and from `DynamicForm` / `FormField`). Bracket-notation completions for
  > non-identifier object keys (e.g. `context.artifacts["integration-jira.issue"]`)
  > are now derived automatically from the injected `typeDefinitions`, so the prop
  > is no longer needed.

  The `monaco-editor` and `@monaco-editor/react` dependencies are removed.

### Patch Changes

- Updated dependencies [e2d6f25]
- Updated dependencies [6d52276]
  - @checkstack/frontend-api@0.6.0
  - @checkstack/common@0.12.0

## 1.10.0

### Minor Changes

- f23f3c9: Add five additive shared UI primitives for list / query state surfaces:

  - `ListEmptyState` - thin wrapper around `EmptyState` with the
    canonical `"No {resource} yet"` headline and an `Inbox` default icon.
  - `QueryErrorState` - inline error UI for failed queries; renders an
    `error`-variant `Alert` with `extractErrorMessage` + a Retry button.
  - `Skeleton` - pulsing placeholder block that drops its animation when
    `usePerformance().isLowPower` is true.
  - `ResponsiveTable` + `MobileCardList` - dual-layout pair for tabular
    data that swaps to a stacked card layout below the `sm` breakpoint
    (pure CSS, no JS media-query gating).
  - `toastSuccess` / `toastError` - canonical verb-phrase and
    `{action}: {message}` (truncated at 100 chars) toast helpers.

  Each primitive ships with Storybook stories and unit tests. No
  existing component or behaviour is changed - Phases 5-7 of the v1
  polishing plan will retrofit consumer pages onto these primitives in
  follow-up PRs. Phase 7 will use the existing `usePerformance()` hook
  directly for low-power gating rather than introducing a separate
  className-composition helper.

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/frontend-api@0.5.2

## 1.9.0

### Minor Changes

- a06b899: Overhaul shell + inline-script health checks with real shell semantics, real ESM execution, and upstream Node/Bun IntelliSense.

  **BREAKING CHANGES**

  - **Shell collector** — the `Execute Script` collector now takes a single `script` string instead of `{ command, args }`. Existing configs are auto-migrated to v2: `command` + `args` are joined with POSIX single-quote escaping into the new `script` field, so behaviour is preserved. Custom UIs that hard-coded `command`/`args` field names need to switch to `script`.
  - **Inline collector** — scripts are now executed as real ES modules in a Bun subprocess (was: `new Function()` inside a Web Worker). The legacy `return X;` style still works (it's auto-wrapped in an async IIFE), but mixed scripts that `import` _and_ `return` at the top level need to use `export default` for their result.

  **FIXES**

  - Shell scripts containing pipes, redirects, `awk`, command substitution, conditionals etc. no longer fail with `ENOENT`. The collector now runs through `sh -c <script>` instead of passing the full expression as `Bun.spawn`'s argv[0]. This was the original `awk … failed with ENOENT` regression.
  - Inline scripts can now `import { loadavg } from "node:os"` (and any other `node:*` or `bun` import). They could not before, because the executor wrapped user code inside `new Function(...)` and ran it in a Web Worker that had no Node module access; the wrapper also made top-level `import` syntactically invalid (`Unexpected token '{'`).
  - Healthcheck editor fields no longer reset while you're editing. The page was re-running its form-state init `useEffect` on every refetch of the configuration query — and that query is invalidated on every realtime `HEALTH_CHECK_RUN_COMPLETED` signal across the platform, so in-progress edits got wiped within seconds. Replaced the naive `useEffect([existingConfig])` with a new `useInitOnceForKey` hook from `@checkstack/ui` that initialises the form only on first load per healthcheck id and ignores background refetches. The hook's decision logic is a pure function (`shouldInitForKey`) and is unit-tested in `useInitOnceForKey.test.ts`.
  - Switching between healthcheck collectors no longer mis-applies the previous collector's tokenizer / language service to the new editor. `MultiTypeEditorField` was reusing the same React instance across collector switches (same `key="script"` in both `DynamicForm` renders) and `selectedType` was initialised from `useState` only once on first mount. After a shell→typescript switch the new collector's TS content rendered through the shell branch (no TS highlighting, no IntelliSense); the reverse direction tokenised shell content through TS and surfaced nonsense errors like `2304 "Cannot find name 'and'"` on shell comments. Now a `useEffect` re-derives `selectedType` whenever `editorTypes` changes to a set that doesn't contain the current selection.
  - Monaco workers are now bundled locally via Vite `?worker` imports and wired up through `MonacoEnvironment.getWorker` in a new `monacoWorkers.ts` module. The default `@monaco-editor/loader` CDN path silently failed CORS on worker scripts in some browsers, leaving Monaco's TS service with only the generic `editorWorkerService` — which is enough for tokenizer-only languages like shell but breaks TypeScript's semantic features entirely. Same module configures the TS service singleton (compiler options, eager-model-sync, diagnostics-options-ignore-1108) at module load instead of inside per-editor `onMount`, so the service starts pre-configured regardless of which language opens first. Migrated from the deprecated `monaco.languages.typescript.*` path to `monaco.typescript.*` (the old path is marked `{ deprecated: true }` in monaco-editor 0.55).
  - `defineIntegration` / `defineHealthCheck` callback parameters are now typed against the schema. Previously the virtual module declared them as `(ctx: unknown) => …`, so writing `defineIntegration(async (context) => { console.log(context.event.eventId) })` produced `'context' is of type 'unknown'. (18046)`. The result type and the shared `IntegrationScriptContext` / `HealthCheckScriptContext` interfaces are now generated together in `scriptContext.ts`, so both the function-arg form and the ambient `declare const context` reference the same schema-typed shape.
  - The shell starter template no longer uses Linux-only `/proc/loadavg` (which fails on macOS satellites with `awk: can't open file /proc/loadavg`). It now reads the 1-minute load average via `uptime` and parses both the Linux (`load average: 0.00, 0.01, 0.05`) and macOS (`load averages: 0.45 0.55 0.65`) output formats with a portable `sed`/`awk`/`tr` pipeline.
  - Starter-template seeding is now self-healing. `DynamicForm`'s schema-defaults `useEffect` fires AFTER child seed effects in React's child-before-parent order, so the previous one-shot seed got clobbered back to `""` by the defaults call on first mount and never re-fired. Replaced the `[]`-deps effect with a two-effect pattern: an observer that latches `hasSeededRef = true` the first time `value` is observed non-empty, and a seed effect that keeps re-installing the starter while the latch is open. Once the seed sticks the latch closes; subsequent edits and realtime refetches don't re-trigger.

  **NEW**

  - The Monaco editor for inline scripts now mounts the real upstream `@types/node` + `bun-types` declarations as a virtual filesystem (lazy-loaded as its own JS chunk), so IntelliSense covers the full Node/Bun stdlib, the `Bun` global, `process.env`, `Buffer`, etc. DOM types are deliberately excluded so suggestions stay focused on the backend surface. `context.config` is typed from the collector's own JSON Schema.
  - New `healthcheckScriptContext` / `integrationScriptContext` helpers (exported from `@checkstack/ui`) build a complete editor bundle in one call: TS declarations (`context.config` / `context.event.payload` + the virtual `@checkstack/healthcheck` / `@checkstack/integration` result-type modules), starter templates per language, and the shell env-var list (with platform-injected `EVENT_ID` / `DELIVERY_ID` / `PAYLOAD_*` for integrations). Both call sites — `CollectorSection.tsx` and `CreateSubscriptionDialog.tsx` — were rewired to use them, fixing a long-standing wiring gap where IntelliSense for injected values silently never reached the editor.
  - Inline scripts can now `import { defineHealthCheck } from "@checkstack/healthcheck"` (or `defineIntegration` for integrations) for a typed return-shape assertion. The editor catches `{ success: "yes" }` as a type error against `HealthCheckScriptResult`. The runtime is just an identity function — the collector rewrites the import to a sibling helper file in the temp dir before executing.
  - Shell editors now autocomplete env-vars after `$` and `${`. The completion list is supplied by `healthcheckScriptContext` (safe-vars whitelist) and `integrationScriptContext` (whitelist + `EVENT_ID` etc. + `PAYLOAD_*` flattened from the event's payload schema). The matcher is pure and unit-tested in `shellEnvVarMatcher.test.ts` so regex regressions are caught locally.
  - Empty editor fields are now seeded with a working starter template per language (inline TS uses `defineHealthCheck`, inline shell does the `awk` load-average check, integration TS shows `defineIntegration` with `context.event`, integration shell lists the `$EVENT_ID` / `$PAYLOAD_*` env vars). Users see a runnable example instead of a blank canvas; once they edit, we leave their content alone.
  - Hardened concurrency + cleanup model documented and tested: each invocation gets its own `mkdtemp` directory + UUID result marker; the `finally` block clears the timeout handle, kills any surviving subprocess (idempotent), and removes the temp directory on success, throw, _and_ timeout. New `concurrency.test.ts` proves 20 parallel inline scripts don't cross wires and that the temp-dir count returns to baseline after throws and timeouts.

  **TESTING**

  Tight unit tests added so changes to the editor surface don't need smoke testing:

  - `scriptContext.test.ts` — 18 tests covering the generated type declarations (including explicit regression guards for `defineIntegration` / `defineHealthCheck` callback params being typed against the shared context interface rather than `unknown`), starter templates (including a guard that the shell starter doesn't depend on Linux-only `/proc/loadavg`), shell env-vars for both healthcheck + integration flavours, plus the schema-flattening utility.
  - `shellEnvVarMatcher.test.ts` — 12 tests covering the bare `$` / braced `${` / partial-name / case-insensitive matching logic that powers Monaco's shell completion.
  - `inline-script-normaliser.test.ts` — 13 tests covering the legacy `return X;` → IIFE wrap path, the ESM-passthrough path, and the `@checkstack/healthcheck` import rewriter.
  - `inline-script-collector.test.ts` — 18 tests including ones that actually execute a script importing `defineHealthCheck` (named-import form) AND using the global `defineHealthCheck` (no import) to prove both code paths resolve at runtime.
  - `concurrency.test.ts` — 4 tests proving 20 parallel runs don't collide and that the temp-dir count returns to baseline after success, throw, and timeout.
  - `useInitOnceForKey.test.ts` — 10 tests proving the healthcheck-editor form state isn't reset when react-query refetches in the background (the original "fields reset while I'm typing" regression).
  - `starterTemplateSelector.test.ts` — 7 tests for the pure decision function powering empty-field seeding.
  - `security.test.ts` — added an integration test that actually executes the portable load-average pipeline through `Bun.spawn` on the current OS, catching `/proc/loadavg`-style regressions at CI time on macOS runners.

  **SECURITY**

  - Same env-var whitelist as before (`PATH`, `HOME`, `USER`, `LANG`, `LC_ALL`, `LC_CTYPE`, `TZ`, `TMPDIR`, `HOSTNAME`, `SHELL`). Backend secrets in the satellite process's environment remain invisible to user scripts.

  See `docs/src/content/docs/backend/script-healthchecks.md` for the full user-facing guide.

## 1.8.3

### Patch Changes

- 1909a61: Address open CodeQL code-scanning findings:

  - **`@checkstack/ui` (`LinksEditor`)**: validate URL scheme on render and on
    add; only `http:` / `https:` URLs are accepted, defeating stored XSS via
    `javascript:` / `data:` schemes in user-supplied hotlinks
    (`js/xss-through-dom`).
  - **`@checkstack/backend-api` (`markdownToPlainText`)**: decode HTML entities
    before stripping tags, then strip tags in a loop until the output
    stabilizes. Decoding `&amp;` last avoids reintroducing tag delimiters
    via `&amp;lt;` round-trips (`js/double-escaping`,
    `js/incomplete-multi-character-sanitization`).
  - **`@checkstack/backend` (`createScopedWsRegistry`)**: drop the
    identity-replacement on the path suffix; the leading-slash invariant
    is documented on `WebSocketRouteRegistry` (`js/identity-replacement`).

## 1.8.2

### Patch Changes

- b627562: Bump direct and transitive dependencies to clear MEDIUM-severity advisories
  that Trivy now surfaces alongside CRITICAL/HIGH.

  Direct version bumps in package.json:

  - `@checkstack/catalog-backend`, `@checkstack/gitops-backend`,
    `@checkstack/healthcheck-frontend`: `uuid` `^13.0.0` → `^14.0.0`
    (GHSA-w5hq-g745-h8pq, missing buffer bounds check in v3/v5/v6). Also
    dropped the now-redundant `@types/uuid` devDependency — uuid 14 ships
    its own types and the npm `@types/uuid` package is a stub.
  - `@checkstack/gitops-backend`: `yaml` `^2.7.0` → `^2.8.3`
    (GHSA-48c2-rrv3-qjmp, stack overflow on deeply nested collections).
  - `@checkstack/dev-server`: `vite` `^5.4.0` → `^8.0.12`
    (GHSA-4w7w-66w2-5vf9, path traversal in optimized-deps `.map` handling)
    and `@vitejs/plugin-react` `^4.3.4` → `^6.0.1` to stay inside the new
    vite peer range.

  Root `overrides` / `resolutions` to bypass transitive pins that block the
  walk:

  - `dompurify` `^3.4.3` — `monaco-editor@0.55.1` pins `dompurify@3.2.7`
    exactly, so the only way to pick up the eight DOMPurify XSS / prototype
    pollution advisories (GHSA-v2wj-7wpq-c8vv et al.) is an override.
    Affects `@checkstack/ui`, which is the only consumer of monaco.
  - `uuid` `^14.0.0` — also forces `bullmq`'s nested `uuid@11.1.0`
    (vulnerable per GHSA-w5hq-g745-h8pq) to the patched line. Affects
    `@checkstack/queue-bullmq-backend`.
  - `yaml` `^2.9.0` — covers transitive resolutions that would otherwise
    pin pre-2.8.3 yaml.

  The CI image scan (`.github/workflows/pr-checks.yml`) and the local
  `bun run audit:*` helper now include `MEDIUM` alongside `CRITICAL,HIGH`,
  so future MEDIUM regressions fail the pipeline. The production Dockerfile
  also strips vendored `test/`, `tests/`, `__tests__/`, `benchmark/`,
  `benchmarks/`, `example/` and `examples/` folders from `node_modules`
  before the runtime stage — those tarball artefacts ship their own
  nested `package.json` (`benchmark`, `tedious-benchmarks`, etc.) which
  Trivy was scanning as if they were real packages.

## 1.8.1

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/frontend-api@0.5.1

## 1.8.0

### Minor Changes

- 1ef2e79: feat: hotlinks on incidents/maintenances and additional links on systems

  Users with `manage` access on an incident, maintenance, or system can now
  attach free-form URL "hotlinks" — Jira tickets, runbooks, dashboards, ticket
  tools, etc. — alongside the existing fields.

  - **Incidents** & **maintenances**: links live on the entity itself and are
    surfaced both in the editor dialog and on the public detail page. Two new
    RPC procedures per plugin (`addLink`, `removeLink`) gated behind the
    existing `manage` access rule. Links are returned as part of
    `getIncident` / `getMaintenance` and cache-invalidated on every link
    mutation.
  - **Systems**: a parallel `system_links` table with `getSystemLinks`,
    `addSystemLink`, `removeSystemLink` procedures. Surfaced inside the
    system editor (next to contacts) and on the read-only system detail
    sidebar. Cache-scoped per-system so list endpoints remain hot.
  - **Shared UI**: a `LinksEditor` component in `@checkstack/ui` does the
    presentation; the three plugins each own their own RPC wiring.

  Database changes ship as additive migrations (new `incident_links`,
  `maintenance_links`, `system_links` tables, all FK-cascaded on parent
  delete). No existing columns or rows are touched.

  The system incident and maintenance history pages now sort by relevance:
  active entries (non-`resolved` incidents, `scheduled` or `in_progress`
  maintenances) appear at the top, with creation date descending as the
  tiebreaker.

- aa89bc5: Replace the bespoke `registerInfrastructureTab()` registry with a standard
  slot-extension contract (`InfrastructureTabsSlot` from
  `@checkstack/infrastructure-common`). Plugins now contribute infrastructure
  tabs via `createSlotExtension`, depending only on the slot owner.

  The slot system in `@checkstack/frontend-api` gains a second type parameter
  on `createSlot<TContext, TMetadata>` so extensions can declare typed static
  metadata at registration time (label, icon, access rules, ordering for the
  infrastructure tab bar). A new `useSlotExtensions(slot)` hook returns typed
  extensions and subscribes to plugin lifecycle changes.

  Each tab body now stacks a **Runtime** sub-section (live state, read-only)
  on top of a **Configuration** sub-section (settings, gated by `canUpdate`).

  **Queue runtime panel.** Surfaces aggregated counts (pending / processing /
  completed / failed) plus three sub-tabs of recent jobs: **Active**, **Recent
  failed** (with the failure message), and **Recent completed** (with
  duration). Job payloads are deliberately not surfaced — they may carry
  secrets and need a separate manage-access gate to be shown.

  To support this, `Queue<T>` gains a required `listJobs(opts)` method
  returning `JobSummary[]` (no payloads), and `QueueStats` gains a
  `scope: "instance" | "cluster"` field. The in-memory queue keeps rolling
  ring buffers (200 entries) for completed/failed history and tracks active
  jobs by id; BullMQ uses native `getJobs`. `QueueManager.listJobs` aggregates
  across queues and sorts (most-recent-first for terminal states, FIFO for
  active/waiting/delayed).

  **Cache runtime panel.** Lists the top N entries by size (or by recency) so
  operators can debug a cache filling up. Values are deliberately omitted —
  PII / secret risk. Backends opt in via an optional `listEntries?` method on
  `CacheProvider`; non-supporting backends return `{ supported: false }` and
  the UI renders a "not supported by this backend" hint. The in-memory cache
  implements it using its existing per-entry byte tracking.

  `CacheStats` also gains `scope: "instance" | "cluster"`.

  **Multi-instance scope warning.** A new `<InstanceScopeBanner>` component in
  `@checkstack/ui` renders a yellow banner above any runtime panel whose
  backend reports `scope: "instance"` — i.e. in-memory queue or cache running
  in a horizontally scaled deployment. The banner explains the metrics are
  local to the responding replica and recommends switching to a clustered
  backend (Redis-backed queue / cache) for cluster-wide visibility.

  **Bug fix — stable cache provider proxy.** `CacheManagerImpl.getProvider()`
  now returns a single stable proxy that delegates to whatever provider is
  currently active. Previously, consumers of `createCachedScope` (and any
  direct `cacheManager.getProvider()` caller) captured the active provider
  reference at plugin-init time. After any `setActiveBackend` call — including
  saving the same memory config in the new Cache tab, which reconstructs the
  in-memory cache — those scopes wrote to an orphaned old provider while the
  runtime panel read stats from the new (empty) one, making the runtime panel
  appear to report 0 keys. With the proxy, all consumers share a single stable
  identity and writes always land in the active provider.

  **Bytes tracking on the in-memory cache.** `InMemoryCache.getStats().sizeBytes`
  now returns a running approximation (UTF-8 bytes of the key plus
  `v8.serialize(value).byteLength`, with a JSON fallback) that's kept in sync
  across all eviction paths. Treat the number as a sanity gauge; it doesn't
  include `Map` per-entry overhead.

  **Pagination.** Both `Queue<T>.listJobs` and `CacheProvider.listEntries?`
  are offset-paginated. Inputs gain an `offset: number`; outputs change to
  `{ items, total: number | null, hasMore: boolean }`. `total` is nullable
  so backends that can't compute it cheaply still paginate via `hasMore`.
  The UI uses the existing `<Pagination>` component with a 25-row default
  page size. `QueueManager.listJobs` aggregates by over-fetching
  `[0, offset+limit)` per queue, merge-sorting, then slicing the window —
  optimal for the single-queue case, acceptable for the multi-queue case
  within the UI's reasonable page-depth bounds. BullMQ uses native offset
  ranges via `getJobs(types, start, end)` plus `getJobCounts` for `total`.

  **Pending tab.** The Queue runtime panel exposes a virtual `"pending"`
  state (waiting ∪ delayed, FIFO). It's now the default sub-tab, since
  "what's queued up?" is the most common question. Per-row state is shown
  when viewing the combined list.

  **Recurring schedules visible under Pending.** Cron- and interval-based
  recurring jobs (e.g. healthchecks) are surfaced under Pending/Delayed
  between fires, with a `nextRunAt` countdown column and a "(recurring)"
  label. `JobSummary` gains optional `nextRunAt: Date` and `recurring:
boolean` fields. The in-memory queue synthesises these rows from its
  `recurringJobs` registry; BullMQ already materialises the next fire of
  each scheduler as a delayed job and we now surface its trigger time and
  the `repeatJobKey`-derived `recurring` flag.

  **Bug fix — drop hook emits with no listeners.** `EventBus.emit` no
  longer enqueues a job when zero listeners (distributed or instance-local)
  are registered for the hook. Previously, hooks like
  `core.plugin.initialized` — emitted on every plugin init but subscribed
  to by nothing in the core repo — accumulated one waiting job per emit
  forever. The in-memory queue's `processNext` short-circuits when there
  are zero consumer groups, so its post-loop cleanup never ran for these
  orphaned jobs. The fix drops the emit at the source and logs a debug
  line. Note: in distributed deployments using a Redis-backed queue, this
  means a subscriber on another replica won't receive an event if no
  replica that emits it has a local listener. Plugins needing cross-process
  delivery must register their listener on every replica that should
  receive the hook.

  **Breaking notes (treated as minor under beta semantics)**:

  - `@checkstack/infrastructure-common` removes `registerInfrastructureTab`
    and `getInfrastructureTabs`; former callers must register an extension
    into `InfrastructureTabsSlot`.
  - `@checkstack/queue-api`'s `Queue<T>` interface requires the new
    `listJobs(opts)` method returning `ListJobsResult` (paginated). Both
    bundled queue backends (memory, BullMQ) are updated; out-of-tree
    implementations will need to add it.
  - `QueueStats` and `CacheStats` add a required `scope` field.
  - `CacheProvider.listEntries?` (when implemented) now returns
    `ListEntriesResult` instead of `CacheEntrySummary[]`.
  - `JobState` adds a `"pending"` variant.

- 3547670: Add `@checkstack/tips-*` — first-run tip and onboarding infrastructure for
  the frontends.

  Three new packages:

  - `@checkstack/tips-common` — RPC contract (`tipsContract`), `TipsApi`
    client definition, and zod schemas. Fully-qualified tip IDs have shape
    `<pluginId>.<localTipId>` and are produced exclusively by
    `qualifyTipId(plugin, localId)` — plugins never write the namespace
    themselves, and a local id with a leading or trailing `.` is rejected,
    so one plugin cannot forge or dismiss a tip in another plugin's
    namespace.
  - `@checkstack/tips-backend` — Postgres-backed dismissal store
    (`user_tip_dismissal` with composite PK on `(user_id, tip_id)`),
    `listDismissed` / `dismiss` / `reset` endpoints scoped to the
    requesting user via the auto-auth middleware, and a
    `auth.userDeleted` hook that cleans up dismissals when a user is
    deleted.
  - `@checkstack/tips-frontend` — `<Tip>` (anchored popover) and
    `<TipBanner>` (inline callout) components plus the `useTipState`
    hook. All three accept `{ plugin, id }` (where `plugin` is the
    caller's `pluginMetadata`) and route through `qualifyTipId` so the
    namespace prefix is enforced at the boundary. Persists per-user on
    the server when logged in, and per-browser in `localStorage`
    (`checkstack.tips.dismissed`) when anonymous, with cross-tab sync via
    the `storage` event.

  `@checkstack/ui`'s `<EmptyState>` gains optional `steps` and `actions`
  props for richer empty-state coaching (numbered onboarding lists +
  primary CTA), and accepts `ReactNode` for `description`. Existing
  callers continue to work unchanged.

  `@checkstack/test-utils-backend`'s `createMockDb` now also mocks
  `insert().values().onConflictDoNothing()` so routers using upsert-or-skip
  semantics can be unit-tested.

### Patch Changes

- 3547670: Give `<DialogContent>` real vertical breathing room between its
  children. The previous `gap-4` on `<DialogContent>` was a no-op because
  the children were rendered inside a single inner wrapper, so
  `<DialogHeader>`, the body, and `<DialogFooter>` all stacked tight
  against each other. The inner wrapper is now a flex column with
  `gap-6`, so headers/descriptions, body content, and footer buttons sit
  apart at the dialog level without callers having to add
  `<div className="space-y-…">` themselves.
- 950d6ec: Fix mobile UserMenu items rendering at zero height, group menu items by
  section, and unstack cramped card headers on small viewports.

  - **UserMenu mobile bug**: On mobile, the user-menu Sheet rendered every
    menu item as a grid row, which combined with `flex-shrink: 1` on each
    item collapsed the buttons whose internal layout uses `display: flex`
    (the items registered with `useNavigate` rather than `<Link>`) to zero
    content height. Switched the mobile container to a flex column with
    `[&>*]:shrink-0` and added `min-h-0` so the sheet scrolls correctly
    when the list overflows.

  - **UserMenu grouping**: Slot extensions now accept an optional `group`
    field. The user menu buckets `UserMenuItemsSlot` extensions by `group`
    and renders each group under a labeled header (`Workspace`,
    `Reliability`, `Configuration`, `Documentation`, `Account`). Existing
    core plugins are tagged with the appropriate group; third-party plugins
    can pick any of these or supply their own label. Untagged extensions
    render last with no header. `UserMenuItemsBottomSlot` is unaffected.

  - **Card header responsiveness**: `CardHeaderRow` (the primitive shared by
    Incident, Maintenance, Auth, Catalog, GitOps and other config cards) now
    stacks vertically on narrow viewports and only switches to a single row
    at the `sm` breakpoint, so titles and adjacent filter controls (e.g.
    status `Select`, "Show resolved" checkbox) no longer cram together on
    mobile. Refactored the Incident and Maintenance config pages to use the
    primitive instead of a hand-rolled `flex items-center justify-between`
    row, and made their `Select` triggers full-width on mobile.

- Updated dependencies [42abfff]
- Updated dependencies [aa89bc5]
- Updated dependencies [950d6ec]
  - @checkstack/common@0.9.0
  - @checkstack/frontend-api@0.5.0

## 1.7.1

### Patch Changes

- 50e5f5f: Runtime plugin system: install + uninstall plugins from npm, GitHub releases
  (including private GitHub Enterprise instances), or tarball uploads at
  runtime, with multi-package bundles, dependency-derived compatibility checks,
  multi-instance coordination via a Postgres artifact store, and
  single-coordinator destructive cleanup.

  Highlights:

  - New `PluginSource` discriminated union and `PluginInstaller` /
    `PluginInstallerRegistry` interfaces in `@checkstack/backend-api`. The
    GitHub variant accepts an optional `apiBaseUrl` so deployments backed by
    GitHub Enterprise can install from `https://ghe.example.com/api/v3`
    instead of `api.github.com`.
  - New `installPackageMetadataSchema` (Zod) in `@checkstack/common` validates
    every plugin's `package.json` at install time. Required fields: `name`,
    `version`, `description`, `author`, `license`, `checkstack.type`,
    `checkstack.pluginId`. Optional: `checkstack.bundle`,
    `checkstack.usageInstructions`, `checkstack.allowInstallScripts`.
  - New `pluginManagerContract` in `@checkstack/pluginmanager-common` with
    `list`, `previewInstall`, `install`, `previewUninstall`, `uninstall`, and
    `events` procedures.
  - New `@checkstack/pluginmanager-frontend` admin UI: installed-plugins list
    with per-row uninstall (typed-confirmation modal, schema/configs/cascade
    toggles), install page with NPM / Tarball Upload / GitHub Release tabs
    (Catalog tab disabled — coming soon), and an events page surfacing the
    install/uninstall audit log.
  - New `bunx @checkstack/scripts plugin-pack` CLI for plugin authors —
    per-package mode produces an npm-shaped tarball; `--bundle` mode produces
    an outer tarball containing every sibling declared in
    `package.json#checkstack.bundle`. Published to npm so external authors
    can `bunx` it directly without a workspace checkout.
  - Compatibility derived from `package.json#dependencies` ranges
    (`semver.satisfies` against the platform's loaded `@checkstack/*`
    versions) — no separate `compatibility` field.
  - Multi-instance: originator persists artifacts + `plugins` rows + broadcasts
    install/uninstall; receiving instances do in-process register/unregister
    only. Destructive ops (drop schema, delete plugin_configs, delete
    artifacts, delete `plugins` rows) run exactly once on the originator.
  - Fresh-instance bootstrap: `loadPlugins()` hydrates any
    `is_uninstallable=true` plugin missing from `node_modules` from the
    artifact store before normal Phase 1 register.
  - New schema: `plugin_artifacts` (tarball storage), `plugin_install_events`
    (audit/error log). `plugins` extended with `version`, `metadata`,
    `source`, `bundle_id`, `is_primary`. Local plugin sync now writes
    `version` from each plugin's `package.json` so the admin UI shows real
    versions instead of `—`.
  - Tarball-upload endpoint (`POST /api/pluginmanager/upload-tarball`) for
    the install UI; access-gated by `pluginmanager.plugin.manage`.
  - Plugin Manager menu link added to the user menu (main grid, alongside
    Profile / Notification Settings / etc.).

  Cross-cutting changes:

  - Backend request/response logging now flows through `rootLogger` (winston)
    instead of `hono/logger`. 5xx responses include the response body inline
    so swallowed early-return errors are visible in the log.
  - The `/api/:pluginId/*` dispatcher now logs which core service is missing
    or which `pluginId` had no metadata when it 500s.
  - New `registerCorePluginMetadata` on `PluginManager` for core routers
    (like the plugin manager itself) that need their metadata visible to the
    RPC dispatcher without going through the full plugin lifecycle.
  - ESLint: `unicorn/no-null` is now disabled globally. Drizzle distinguishes
    between `null` (writes a real SQL NULL) and `undefined` (skip the column
    on insert), so treating them as interchangeable produced latent bugs at
    the persistence boundary. The bulk of the patch-bumped packages above
    reflect lint-fix touches that landed when this rule was relaxed.
  - Workspace-wide license normalization to `Elastic-2.0` (matches
    `LICENSE.md`). Every `package.json` in the workspace now declares the
    same SPDX identifier; the patch bumps capture this.

  Plugin packages (every `plugins/*`): added a `pack` npm script
  (`bunx @checkstack/scripts plugin-pack`), mirrored each plugin's
  `pluginId` from `plugin-metadata.ts` into `package.json#checkstack.pluginId`
  so install-time validation passes, stubbed any missing required metadata
  fields (`description`, `author`, `license`), and added
  `checkstack.bundle` to multi-package plugin primaries (telegram, rcon, ssh,
  jira, queue-bullmq, queue-memory, cache-memory).

  Breaking changes:

  - The legacy single-method `PluginInstaller` interface (`install(packageName)`)
    is removed. Callers must use `coreServices.pluginInstallerRegistry`.
  - The old `pluginAdminContract` and `createPluginAdminRouter` are removed.
    Replaced by `pluginManagerContract` in `@checkstack/pluginmanager-common`
    and `createPluginManagerRouter` in `core/backend`.
  - `@checkstack/test-utils-backend` no longer exports
    `createMockPluginInstaller` / `MockPluginInstaller` (the legacy interface
    it shimmed is gone).

  Note: bumps are limited to `minor` (for packages with new public API
  surface) and `patch` (for downstream consumers, license normalization,
  and lint fixes). No `major` bumps despite the `PluginInstaller` removal —
  the legacy interface had no third-party consumers in the wild before this
  runtime plugin system landed, and the contract surface is the same shape
  modulo the rename.

- Updated dependencies [50e5f5f]
  - @checkstack/common@0.8.0
  - @checkstack/frontend-api@0.4.2

## 1.7.0

### Minor Changes

- 32d52c6: Fix several modal/sheet/overlay closing issues:

  - Replace the custom `DropdownMenu` container with a Radix-based `Popover` (desktop) and `Sheet` (mobile). The previous mobile implementation suppressed outside-click closing, leaving the notification bell's panel only closable by clicking the bell again. `UserMenu` and `NotificationBell` were updated to the new pattern. Leaf primitives `DropdownMenuItem`, `DropdownMenuLabel`, and `DropdownMenuSeparator` are preserved (now backed by a `MenuCloseContext`) so existing call sites continue to work.
  - Fix `Dialog` outside-click closing. The previous structure made `DialogPrimitive.Content` cover the full viewport, so Radix never registered clicks on the dimmed area as "outside" — only ESC could close the modal. The centering wrapper is now a non-Content `<div>` and the actual modal box is the Content, so outside-click closes correctly. A visible X button is now rendered by default; pass `hideCloseButton` to suppress it (e.g. for the search overlay where it would clash with a custom header).
  - Export a standalone `useIsMobile` hook and a new `Popover` primitive.
  - Prevent Radix's auto-focus-return on `NotificationBell` and `UserMenu` overlays. Closing via an item with a `<Link>` (e.g. "View all notifications") would synchronously refocus the trigger via `onCloseAutoFocus`, stealing focus from the link mid-click on pages where another element held focus and requiring a second click to navigate.

### Patch Changes

- Updated dependencies [32d52c6]
  - @checkstack/frontend-api@0.4.1

## 1.6.1

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/frontend-api@0.4.0

## 1.6.0

### Minor Changes

- 8d1ef12: Added Categorical Anomaly Detection (Dominance Drift) support for non-numeric healthcheck values, and introduced Slider UI components for sensitivity and confirmation window anomaly settings.

### Patch Changes

- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/frontend-api@0.3.11

## 1.5.1

### Patch Changes

- c4e7560: Fix data integrity, cache invalidation, and mobile UI issues

  - **Centralized mutation cache invalidation**: Every mutation now automatically invalidates its plugin's query cache on success via the shared `createProcedureHook` in `orpc-query.tsx`. This ensures all views stay in sync without requiring individual components to remember manual `invalidateQueries` calls.
  - **Fixed oRPC query key matching**: Query keys use nested arrays (`[["pluginId"]]`) to correctly match oRPC's `[pathArray, options]` key structure. Fixed the broken flat-string pattern in `SystemBadgeDataProvider`.
  - **Fixed hourly aggregation duplication**: Added `NULLS NOT DISTINCT` to the `health_check_aggregates` unique constraint so local runs (`source_id = NULL`) correctly conflict-match instead of creating duplicate hourly buckets. Includes a migration to clean up existing duplicates.
  - **Fixed modal scrolling on mobile**: Added `max-height` + `overflow-y-auto` to `ConfirmationModal`, and refactored `Dialog` from translate-centering to flex-centering with `dvh` units for reliable mobile scroll containment.

- Updated dependencies [c4e7560]
  - @checkstack/frontend-api@0.3.10

## 1.5.0

### Minor Changes

- 3da7582: Fix favicon not loading in production container and add NotFound page

  - **Backend**: Fix static file serving so root-level files like `/favicon.svg` are served from the dist directory before the SPA fallback catches them
  - **UI**: Add `NotFound` component with stacked-checkmark logo, physics-inspired falling "4" animation, and low-power device fallback
  - **Frontend**: Add catch-all `*` route to display the NotFound page for unmatched routes, and add the Checkstack logo to the navbar
  - **Favicon**: Redesign with stacked checkmarks in the brand purple/indigo palette

## 1.4.0

### Minor Changes

- bb1fea0: Redesign system detail page with hero banner, two-column layout, plugin metric tiles, and health check slide-over drawer.

  ### New Components

  - **MetricTile** (`@checkstack/ui`): Compact stat tile with icon, label, value, variant coloring
  - **Sheet** (`@checkstack/ui`): Slide-over drawer built on Radix Dialog primitives

  ### New Extension Slot

  - **SystemOverviewMetricsSlot** (`@checkstack/catalog-common`): Plugin-contributed at-a-glance metric tiles in the system detail hero banner

  ### Layout Changes

  - System detail page now uses a hero banner with breadcrumb, status badges, and metric tile strip
  - Two-column layout: monitoring content (left) and system context (right)
  - Health checks rendered as compact card rows instead of heavy accordions
  - Clicking a health check opens a slide-over drawer with summary tiles, timeline charts, and recent runs
  - Right column uses lightweight borderless sections with dividers instead of heavy Card wrappers

  ### Plugin Extensions

  - Health check, SLO, Incident, and Maintenance plugins each contribute a metric tile to the hero banner

### Patch Changes

- bb1fea0: feat: implement active incident and maintenance overview sheets on dashboard

  - Replaces direct routing on status cards with slide-out overview sheets to gracefully degrade for users without manage permissions
  - Refactors dashboard system groups into a clean table-style list layout for better density
  - Makes global status cards more compact

## 1.3.6

### Patch Changes

- 4b0934d: Refactored UserMenu to use a responsive grid layout, improved menu item alignment, and implemented a full-screen scrollable portal for mobile devices. Fixed an issue where the UserMenu would instantly close and reopen when clicking the trigger while the menu was open.

## 1.3.5

### Patch Changes

- 286491a: Added automatic FPS detection that enables "Low Power Mode" once for devices running below 50 FPS, ensuring smooth performance even for users unaware of the manual toggle.

## 1.3.4

### Patch Changes

- 692c717: Increased the brightness and color intensity of the AmbientBackground auroras to ensure high visibility through the 1px grid lines.

## 1.3.3

### Patch Changes

- 594eecc: Implemented a manual "Low Power Mode" toggle in the user menu, allowing users to explicitly disable expensive visual effects. This replaces the previous automatic performance diagnostics with a more predictable, user-controlled system that persists to localStorage while still respecting OS-level "Reduced Motion" settings.

## 1.3.2

### Patch Changes

- 0388000: Implemented a global performance-aware UI infrastructure that detects hardware capabilities (using heuristics and frame-budget benchmarks) to automatically disable expensive CSS animations, backdrop-blurs, and glassmorphism effects on low-power or non-hardware-accelerated devices.

## 1.3.1

### Patch Changes

- 765b764: Optimize AmbientBackground performance by replacing thousand-div grid with a single-element CSS mask and hardware-accelerated Aurora Mesh animations.

## 1.3.0

### Minor Changes

- 26d8bae: Distributed satellite health checks and Assignment IDE page

  **Satellite System**

  - New `satellite-backend`, `satellite-common`, `satellite-frontend`, and `satellite` agent packages for distributed health check execution
  - WebSocket-based satellite connectivity with authentication, heartbeats, and live configuration push
  - Satellite management UI with create dialog, status badges, and list page

  **Live Configuration Updates**

  - Added `assignmentChanged` hook to `healthcheck-backend` for cross-plugin communication
  - `satellite-backend` subscribes to assignment changes and pushes config updates to connected satellites in real-time

  **Assignment IDE Page**

  - Replaced the 1028-line modal-based `SystemHealthCheckAssignment` component with a full-page IDE layout
  - New modular components: `AssignmentTree`, `GeneralPanel`, `ThresholdsPanel`, `RetentionPanel`, `ExecutionPanel`
  - Added unassign capability and sorted assignment lists for stable ordering

  **Shared IDE Primitives**

  - Extracted `IDETreeNode`, `IDETreeSection`, `IDEStatusBar`, `IDELayout` to `@checkstack/ui` for cross-plugin reuse
  - Migrated existing health check IDE editor to use shared primitives

  **Infrastructure**

  - Added `Dockerfile.satellite` for containerized satellite deployment
  - WebSocket route registry in `@checkstack/backend` and `@checkstack/backend-api`

## 1.2.1

### Patch Changes

- d1a2796: Enforce stricter code quality standards and eliminate AI slop anti-patterns.

  **New utility**

  - `extractErrorMessage(error, fallback?)` in `@checkstack/common` for consistent error extraction

  **ESLint rules**

  - `react-hooks/rules-of-hooks` and `exhaustive-deps` for hook correctness
  - `no-console` in frontend packages — forces `toast` over silent `console.error`
  - `no-restricted-syntax` banning `instanceof Error` — forces `extractErrorMessage`
  - Custom `no-eslint-disable-any` rule preventing `@typescript-eslint/no-explicit-any` circumvention

  **Refactoring**

  - Replace 141 `instanceof Error` boilerplate patterns across the codebase
  - Replace swallowed `console.error` with user-visible `toast.error()` feedback
  - Remove 15 redundant `as` type casts in IntegrationsPage and ProviderConnectionsPage
  - Consolidate 3 identical callback handlers into `handleDialogClose`
  - Fix conditional React hook call in `FormField.tsx`
  - Fix unstable useMemo deps in `Dashboard.tsx`
  - Replace `useEffect`→`setState` with derived `useMemo` in `RegisterPage.tsx`
  - Rewrite `keystore.test.ts` with typed `DrizzleMockChain` (eliminating 7 `any` suppressions)
  - Delete obvious comments in `encryption.ts` and Teams `provider.ts`

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5
  - @checkstack/frontend-api@0.3.9

## 1.2.0

### Minor Changes

- 23c80bc: ### Jira Data Center Support

  Added support for on-premise Jira Data Center installations alongside existing Jira Cloud support:

  - **Authentication mode switching**: New `authMode` field (`cloud` | `datacenter`) on connection configuration. Cloud uses Basic Auth (email + API token), Data Center uses Bearer Auth (Personal Access Token).
  - **API version routing**: Automatically selects REST API v3 for Cloud and v2 for Data Center.
  - **Description format**: Cloud uses Atlassian Document Format (ADF), Data Center uses plain text.
  - **Connection schema v2**: Backward-compatible — defaults to `cloud` mode for existing connections.

  ### DynamicForm `x-hidden-when` Conditional Visibility

  New generic platform feature for conditionally hiding form fields based on sibling field values:

  - Added `x-hidden-when` metadata extension to `ConfigMeta` and `JsonSchemaProperty`.
  - DynamicForm automatically hides fields and skips their validation when conditions match.
  - Used by Jira integration to hide the email field when `authMode` is `datacenter`.

## 1.1.5

### Patch Changes

- 95aa716: Fix LDAP CA certificate input: The custom CA certificate field was rendered as a single-line password input, which stripped newlines from PEM certificates and caused TLS connection failures ("Failed to connect"). The field now renders as a multi-line secret textarea that properly preserves PEM format while still encrypting the value in storage.

## 1.1.4

### Patch Changes

- c0c0ed2: Fix LDAP group-to-role mapping not assigning roles on login. The LDAP search now explicitly requests the `memberOf` operational attribute, which is not returned by default. Also fixes array flattening that discarded multi-valued group memberships, and adds case-insensitive DN comparison for group matching. The test LDAP environment now uses `groupOfUniqueNames` to enable the memberOf overlay. Additionally, the DynamicForm validation no longer blocks saving when optional array fields (like group mappings) are empty.

## 1.1.3

### Patch Changes

- 6c743d4: Resolve AJV version mismatch and update to 8.18.0 for security reasons. Also fixed a TypeScript error in the HealthCheck latency chart caused by the Recharts v3 API change.
- Updated dependencies [67158e2]
  - @checkstack/common@0.6.4
  - @checkstack/frontend-api@0.3.8

## 1.1.2

### Patch Changes

- Updated dependencies [0603d39]
  - @checkstack/frontend-api@0.3.7

## 1.1.1

### Patch Changes

- a340781: Improve accessibility of SubscribeButton component by adding appropriate ARIA labels and attributes.
- 8d2660d: Added `@testing-library/react` to devDependencies.
- Updated dependencies [0ebbe56]
  - @checkstack/common@0.6.3
  - @checkstack/frontend-api@0.3.6

## 1.1.0

### Minor Changes

- c842373: ## Animated Numbers & Availability Stats Live Updates

  ### Features

  - **AnimatedNumber component** (`@checkstack/ui`): New reusable component that displays numbers with a smooth "rolling" animation when values change. Uses `requestAnimationFrame` with eased interpolation for a polished effect.
  - **useAnimatedNumber hook** (`@checkstack/ui`): Underlying hook for the animation logic, can be used directly for custom implementations.
  - **Live availability updates**: Availability stats (31-day and 365-day) now automatically refresh when new health check runs are received via signals.

  ### Usage

  ```tsx
  import { AnimatedNumber } from "@checkstack/ui";

  <AnimatedNumber
    value={99.95}
    suffix="%"
    decimals={2}
    duration={500}
    className="text-2xl font-bold text-green-500"
  />;
  ```

## 1.0.0

### Major Changes

- f676e11: Add script execution support and migrate CodeEditor to Monaco

  **Integration providers** (`@checkstack/integration-script-backend`):

  - **Script** - Execute TypeScript/JavaScript with context object
  - **Bash** - Execute shell scripts with environment variables ($EVENT*ID, $PAYLOAD*\*)

  **Health check collectors** (`@checkstack/healthcheck-script-backend`):

  - **InlineScriptCollector** - Run TypeScript directly for health checks
  - **ExecuteCollector** - Bash syntax highlighting for command field

  **CodeEditor migration to Monaco** (`@checkstack/ui`):

  - Replaced CodeMirror with Monaco Editor (VS Code's editor)
  - Full TypeScript/JavaScript IntelliSense with custom type definitions
  - Added `generateTypeDefinitions()` for JSON Schema → TypeScript conversion
  - Removed all CodeMirror dependencies

  **Type updates** (`@checkstack/common`):

  - Added `javascript`, `typescript`, and `bash` to `EditorType` union

### Patch Changes

- Updated dependencies [f676e11]
  - @checkstack/common@0.6.2
  - @checkstack/frontend-api@0.3.5

## 0.5.3

### Patch Changes

- e5079e1: Add contacts management to system editor

  - **catalog-frontend**: New `ContactsEditor` component allows adding/removing platform users and external mailboxes as system contacts directly from the system editor dialog
  - **catalog-common**: Added `instanceAccess` override to contacts RPC endpoints for correct single-resource RLAC checking
  - **ui**: Fixed Tabs component to use `type="button"` to prevent form submission when used inside forms

- 9551fd7: Fix creator display in incident and maintenance status updates

  - Show the creator's profile name instead of UUID in status updates
  - For maintenances, now properly displays the creator name (was missing)
  - For incidents, replaces UUID with human-readable profile name
  - System-generated updates (automatic maintenance transitions) show no creator

## 0.5.2

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/common@0.6.1
  - @checkstack/frontend-api@0.3.4

## 0.5.1

### Patch Changes

- 090143b: ### Health Check Aggregation & UI Fixes

  **Backend (`healthcheck-backend`):**

  - Fixed tail-end bucket truncation where the last aggregated bucket was cut off at the interval boundary instead of extending to the query end date
  - Added `rangeEnd` parameter to `reaggregateBuckets()` to properly extend the last bucket
  - Fixed cross-tier merge logic (`mergeTieredBuckets`) to prevent hourly aggregates from blocking fresh raw data

  **Schema (`healthcheck-common`):**

  - Added `bucketEnd` field to `AggregatedBucketBaseSchema` so frontends know the actual end time of each bucket

  **Frontend (`healthcheck-frontend`):**

  - Updated all components to use `bucket.bucketEnd` instead of calculating from `bucketIntervalSeconds`
  - Fixed aggregation mode detection: changed `>` to `>=` so 7-day queries use aggregated data when `rawRetentionDays` is 7
  - Added ref-based memoization in `useHealthCheckData` to prevent layout shift during signal-triggered refetches
  - Exposed `isFetching` state to show loading spinner during background refetches
  - Added debounced custom date range with Apply button to prevent fetching on every field change
  - Added validation preventing start date >= end date in custom ranges
  - Added sparkline downsampling: when there are 60+ data points, they are aggregated into buckets with informative tooltips

  **UI (`ui`):**

  - Fixed `DateRangeFilter` presets to use true sliding windows (removed `startOfDay` from 7-day and 30-day ranges)
  - Added `disabled` prop to `DateRangeFilter` and `DateTimePicker` components
  - Added `onCustomChange` prop to `DateRangeFilter` for debounced custom date handling
  - Improved layout: custom date pickers now inline with preset buttons on desktop
  - Added responsive mobile layout: date pickers stack vertically with down arrow
  - Added validation error display for invalid date ranges

## 0.5.0

### Minor Changes

- 223081d: Add icon support to PageLayout and improve mobile responsiveness

  **PageLayout Icons:**

  - Added required `icon` prop to `PageLayout` and `PageHeader` components that accepts a Lucide icon component reference
  - Icons are rendered with consistent `h-6 w-6 text-primary` styling
  - Updated all page components to include appropriate icons in their headers

  **Mobile Layout Improvements:**

  - Standardized responsive padding in main app shell (`p-3` on mobile, `p-6` on desktop)
  - Added `CardHeaderRow` component for mobile-safe card headers with proper wrapping
  - Improved `DateRangeFilter` responsive behavior with vertical stacking on mobile
  - Migrated pages to use `PageLayout` for consistent responsive behavior

## 0.4.1

### Patch Changes

- 538e45d: Fixed 24-hour date range not returning correct data and improved chart display

  - Fixed missing `endDate` parameter in raw data queries causing data to extend beyond selected time range
  - Fixed incorrect 24-hour date calculation using `setHours()` - now uses `date-fns` `subHours()` for correct date math
  - Refactored `DateRangePreset` from string union to enum for improved type safety and IDE support
  - Exported `getPresetRange` function for reuse across components
  - Changed chart x-axis domain from `["auto", "auto"]` to `["dataMin", "dataMax"]` to remove padding gaps

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/frontend-api@0.3.3

## 0.4.0

### Minor Changes

- d1324e6: Enhanced DateTimePicker with calendar popup and independent field editing

  - Added calendar popup using `react-day-picker` and Radix Popover for date selection
  - Implemented independent input fields for day, month, year, hour, and minute
  - Added input validation with proper clamping on blur (respects leap years)
  - Updated `onChange` signature to `Date | undefined` to handle invalid states
  - Fixed Dialog focus ring clipping by adding wrapper with negative margin/padding

### Patch Changes

- 2c0822d: ### Queue System

  - Added cron pattern support to `scheduleRecurring()` - accepts either `intervalSeconds` or `cronPattern`
  - BullMQ backend uses native cron scheduling via `pattern` option
  - InMemoryQueue implements wall-clock cron scheduling with `cron-parser`

  ### Maintenance Backend

  - Auto status transitions now use cron pattern `* * * * *` for precise second-0 scheduling
  - User notifications are now sent for auto-started and auto-completed maintenances
  - Refactored to call `addUpdate` RPC for status changes, centralizing hook/signal/notification logic

  ### UI

  - DateTimePicker now resets seconds and milliseconds to 0 when time is changed

## 0.3.1

### Patch Changes

- Updated dependencies [8a87cd4]
  - @checkstack/common@0.5.0
  - @checkstack/frontend-api@0.3.2

## 0.3.0

### Minor Changes

- 83557c7: ## CodeEditor Multi-Language Support

  - **Refactored CodeEditor** into modular architecture with language-specific support
  - **Added language modes**: JSON, YAML, XML, and Markdown with custom indentation and syntax highlighting
  - **Smart Enter key behavior**: Bracket/tag splitting (e.g., `<div></div>` → proper split on Enter)
  - **Autocomplete fix**: Enter key now correctly selects completions instead of inserting newlines
  - **Click area fix**: Entire editor area is now clickable (per official CodeMirror minHeight docs)
  - **Line numbers**: Now visible with proper gutter styling
  - **185 comprehensive tests** for all language indentation and template position validation

- 6dbfab8: Replace react-simple-code-editor with @uiw/react-codemirror for better maintenance and features. Added new `CodeEditor` component as a reusable abstraction for code editing with syntax highlighting.

### Patch Changes

- d316128: Add "None" option to optional Select fields in DynamicForm

  **Bug Fix:**

  - Optional select fields (using `x-options-resolver` or enums) now display a "None" option at the top of the dropdown
  - Selecting "None" clears the field value, allowing users to unset previously selected values
  - This fixes the issue where optional fields like `defaultRole` in authentication strategies could not be cleared after selection

- Updated dependencies [83557c7]
  - @checkstack/common@0.4.0
  - @checkstack/frontend-api@0.3.1

## 0.2.4

### Patch Changes

- d94121b: Add group-to-role mapping for SAML and LDAP authentication

  **Features:**

  - SAML and LDAP users can now be automatically assigned Checkstack roles based on their directory group memberships
  - Configure group mappings in the authentication strategy settings with dynamic role dropdowns
  - Managed role sync: roles configured in mappings are fully synchronized (added when user gains group, removed when user leaves group)
  - Unmanaged roles (manually assigned, not in any mapping) are preserved during sync
  - Optional default role for all users from a directory

  **Bug Fix:**

  - Fixed `x-options-resolver` not working for fields inside arrays with `.default([])` in DynamicForm schemas

## 0.2.3

### Patch Changes

- f6464a2: Fix theme toggle showing incorrect state when system theme is used

  - Added `resolvedTheme` property to `ThemeProvider` that returns the actual computed theme ("light" or "dark"), resolving "system" to the user's OS preference
  - Updated `NavbarThemeToggle` and `ThemeToggleMenuItem` to use `resolvedTheme` instead of `theme` for determining toggle state
  - Changed default theme from "light" to "system" so non-logged-in users respect their OS color scheme preference

## 0.2.2

### Patch Changes

- Updated dependencies [4eed42d]
  - @checkstack/frontend-api@0.3.0

## 0.2.1

### Patch Changes

- 7a23261: ## TanStack Query Integration

  Migrated all frontend components to use `usePluginClient` hook with TanStack Query integration, replacing the legacy `forPlugin()` pattern.

  ### New Features

  - **`usePluginClient` hook**: Provides type-safe access to plugin APIs with `.useQuery()` and `.useMutation()` methods
  - **Automatic request deduplication**: Multiple components requesting the same data share a single network request
  - **Built-in caching**: Configurable stale time and cache duration per query
  - **Loading/error states**: TanStack Query provides `isLoading`, `error`, `isRefetching` states automatically
  - **Background refetching**: Stale data is automatically refreshed when components mount

  ### Contract Changes

  All RPC contracts now require `operationType: "query"` or `operationType: "mutation"` metadata:

  ```typescript
  const getItems = proc()
    .meta({ operationType: "query", access: [access.read] })
    .output(z.array(itemSchema))
    .query();

  const createItem = proc()
    .meta({ operationType: "mutation", access: [access.manage] })
    .input(createItemSchema)
    .output(itemSchema)
    .mutation();
  ```

  ### Migration

  ```typescript
  // Before (forPlugin pattern)
  const api = useApi(myPluginApiRef);
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    api.getItems().then(setItems);
  }, [api]);

  // After (usePluginClient pattern)
  const client = usePluginClient(MyPluginApi);
  const { data: items, isLoading } = client.getItems.useQuery({});
  ```

  ### Bug Fixes

  - Fixed `rpc.test.ts` test setup for middleware type inference
  - Fixed `SearchDialog` to use `setQuery` instead of deprecated `search` method
  - Fixed null→undefined warnings in notification and queue frontends

- Updated dependencies [7a23261]
  - @checkstack/frontend-api@0.2.0
  - @checkstack/common@0.3.0

## 0.2.0

### Minor Changes

- 9faec1f: # Unified AccessRule Terminology Refactoring

  This release completes a comprehensive terminology refactoring from "permission" to "accessRule" across the entire codebase, establishing a consistent and modern access control vocabulary.

  ## Changes

  ### Core Infrastructure (`@checkstack/common`)

  - Introduced `AccessRule` interface as the primary access control type
  - Added `accessPair()` helper for creating read/manage access rule pairs
  - Added `access()` builder for individual access rules
  - Replaced `Permission` type with `AccessRule` throughout

  ### API Changes

  - `env.registerPermissions()` → `env.registerAccessRules()`
  - `meta.permissions` → `meta.access` in RPC contracts
  - `usePermission()` → `useAccess()` in frontend hooks
  - Route `permission:` field → `accessRule:` field

  ### UI Changes

  - "Roles & Permissions" tab → "Roles & Access Rules"
  - "You don't have permission..." → "You don't have access..."
  - All permission-related UI text updated

  ### Documentation & Templates

  - Updated 18 documentation files with AccessRule terminology
  - Updated 7 scaffolding templates with `accessPair()` pattern
  - All code examples use new AccessRule API

  ## Migration Guide

  ### Backend Plugins

  ```diff
  - import { permissionList } from "./permissions";
  - env.registerPermissions(permissionList);
  + import { accessRules } from "./access";
  + env.registerAccessRules(accessRules);
  ```

  ### RPC Contracts

  ```diff
  - .meta({ userType: "user", permissions: [permissions.read.id] })
  + .meta({ userType: "user", access: [access.read] })
  ```

  ### Frontend Hooks

  ```diff
  - const canRead = accessApi.usePermission(permissions.read.id);
  + const canRead = accessApi.useAccess(access.read);
  ```

  ### Routes

  ```diff
  - permission: permissions.entityRead.id,
  + accessRule: access.read,
  ```

### Patch Changes

- Updated dependencies [9faec1f]
- Updated dependencies [f533141]
  - @checkstack/common@0.2.0
  - @checkstack/frontend-api@0.1.0

## 0.1.0

### Minor Changes

- 8e43507: # Button component defaults to type="button"

  The `Button` component now defaults to `type="button"` instead of the HTML default `type="submit"`. This prevents accidental form submissions when buttons are placed inside forms but aren't intended to submit.

  ## Changes

  - Default `type` prop is now `"button"` instead of the HTML implicit `"submit"`
  - Form submission buttons must now explicitly set `type="submit"`

  ## Migration

  No migration needed if your submit buttons already have `type="submit"` explicitly set (recommended practice). If you have buttons that should submit forms but don't have an explicit type, add `type="submit"`:

  ```diff
  - <Button onClick={handleSubmit}>Submit</Button>
  + <Button type="submit">Submit</Button>
  ```

### Patch Changes

- 97c5a6b: Fixed DOM clobbering issue in DynamicForm by prefixing field IDs with 'field-'. Previously, schema fields with names matching native DOM properties (like 'nodeName', 'tagName', 'innerHTML') could shadow those properties, causing floating-ui and React to crash during DOM traversal.
- Updated dependencies [8e43507]
  - @checkstack/common@0.1.0
  - @checkstack/frontend-api@0.0.4

## 0.0.4

### Patch Changes

- f5b1f49: Extended DynamicForm type definitions with additional JSON Schema metadata properties.
- Updated dependencies [f5b1f49]
  - @checkstack/common@0.0.3
  - @checkstack/frontend-api@0.0.3

## 0.0.3

### Patch Changes

- cb82e4d: Improved `counter` and `pie` auto-chart types to show frequency distributions instead of just the latest value. Both chart types now count occurrences of each unique value across all runs/buckets, making them more intuitive for visualizing data like HTTP status codes.

  Changed HTTP health check chart annotations: `statusCode` now uses `pie` chart (distribution view), `contentType` now uses `counter` chart (frequency count).

  Fixed scrollbar hopping when health check signals update the accordion content. All charts now update silently without layout shift or loading state flicker.

  Refactored health check visualization architecture:

  - `HealthCheckStatusTimeline` and `HealthCheckLatencyChart` now accept `HealthCheckDiagramSlotContext` directly, handling data transformation internally
  - `HealthCheckDiagram` refactored to accept context from parent, ensuring all visualizations share the same data source and update together on signals
  - `HealthCheckSystemOverview` simplified to use `useHealthCheckData` hook for consolidated data fetching with automatic signal-driven refresh

  Added `silentRefetch()` method to `usePagination` hook for background data refreshes without showing loading indicators.

  Fixed `useSignal` hook to use a ref pattern internally, preventing stale closure issues. Callbacks now always access the latest values without requiring manual memoization or refs in consumer components.

  Added signal handling to `useHealthCheckData` hook for automatic chart refresh when health check runs complete.

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/common@0.0.2
  - @checkstack/frontend-api@0.0.2

## 0.1.2

### Patch Changes

- 52231ef: # Auth Settings Page Refactoring

  ## Auth Frontend

  Refactored the `AuthSettingsPage` into modular, self-contained tab components:

  - **New Components**: Created `UsersTab`, `RolesTab`, `StrategiesTab`, and `ApplicationsTab` components
  - **Dynamic Tab Visibility**: Tabs are now conditionally shown based on user permissions
  - **Auto-Select Logic**: Automatically selects the first available tab if the current tab becomes inaccessible
  - **Self-Contained State**: Each tab component manages its own state, handlers, and dialogs, reducing prop drilling

  ## UI Package

  - **Responsive Tabs**: Tabs now use column layout on small screens and row layout on medium+ screens

- b0124ef: Fix light mode contrast for semantic color tokens

  Updated the theme system to use a two-tier pattern for semantic colors:

  - Base tokens (`text-destructive`, `text-success`, etc.) are used for text on light backgrounds (`bg-{color}/10`)
  - Foreground tokens (`text-destructive-foreground`, etc.) are now white/contrasting and used for text on solid backgrounds

  This fixes poor contrast issues with components like the "Incident" badge which had dark red text on a bright red background in light mode.

  Components updated: Alert, InfoBanner, HealthBadge, Badge, PermissionDenied, SystemDetailPage

- 54cc787: ### Fix Access Denied Flash on Page Load

  Fixed the "Access Denied" screen briefly flashing when loading permission-protected pages.

  **Root cause:** The `usePermissions` hook was setting `loading: false` when the session was still pending, causing a brief moment where permissions appeared to be denied.

  **Changes:**

  - `usePermissions` hook now waits for session to finish loading (`isPending`) before determining permission state
  - `PageLayout` component now treats `loading=undefined` with `allowed=false` as a loading state
  - `AuthSettingsPage` now explicitly waits for permission hooks to finish loading before checking access

  **Result:** Pages show a loading spinner until permissions are fully resolved, eliminating the flash.

- a65e002: Add compile-time type safety for Lucide icon names

  - Add `LucideIconName` type and `lucideIconSchema` Zod schema to `@checkstack/common`
  - Update backend interfaces (`AuthStrategy`, `NotificationStrategy`, `IntegrationProvider`, `CommandDefinition`) to use `LucideIconName`
  - Update RPC contracts to use `lucideIconSchema` for proper type inference across RPC boundaries
  - Simplify `SocialProviderButton` to use `DynamicIcon` directly (removes 30+ lines of pascalCase conversion)
  - Replace static `iconMap` in `SearchDialog` with `DynamicIcon` for dynamic icon rendering
  - Add fallback handling in `DynamicIcon` when icon name isn't found
  - Fix legacy kebab-case icon names to PascalCase: `mail`→`Mail`, `send`→`Send`, `github`→`Github`, `key-round`→`KeyRound`, `network`→`Network`, `AlertCircle`→`CircleAlert`

- Updated dependencies [a65e002]
- Updated dependencies [ae33df2]
- Updated dependencies [32ea706]
  - @checkstack/common@0.2.0
  - @checkstack/frontend-api@0.1.0

## 0.1.1

### Patch Changes

- Updated dependencies [0f8cc7d]
  - @checkstack/frontend-api@0.0.3

## 0.1.0

### Minor Changes

- ffc28f6: ### Anonymous Role and Public Access

  Introduces a configurable "anonymous" role for managing permissions available to unauthenticated users.

  **Core Changes:**

  - Added `userType: "public"` - endpoints accessible by both authenticated users (with their permissions) and anonymous users (with anonymous role permissions)
  - Renamed `userType: "both"` to `"authenticated"` for clarity
  - Renamed `isDefault` to `isAuthenticatedDefault` on Permission interface
  - Added `isPublicDefault` flag for permissions that should be granted to the anonymous role by default

  **Backend Infrastructure:**

  - New `anonymous` system role created during auth-backend initialization
  - New `disabled_public_default_permission` table tracks admin-disabled public defaults
  - `autoAuthMiddleware` now checks anonymous role permissions for unauthenticated public endpoint access
  - `AuthService.getAnonymousPermissions()` with 1-minute caching for performance
  - Anonymous role filtered from `getRoles` endpoint (not assignable to users)
  - Validation prevents assigning anonymous role to users

  **Catalog Integration:**

  - `catalog.read` permission now has both `isAuthenticatedDefault` and `isPublicDefault`
  - Read endpoints (`getSystems`, `getGroups`, `getEntities`) now use `userType: "public"`

  **UI:**

  - New `PermissionGate` component for conditionally rendering content based on permissions

- b354ab3: # Strategy Instructions Support & Telegram Notification Plugin

  ## Strategy Instructions Interface

  Added `adminInstructions` and `userInstructions` optional fields to the `NotificationStrategy` interface. These allow strategies to export markdown-formatted setup guides that are displayed in the configuration UI:

  - **`adminInstructions`**: Shown when admins configure platform-wide strategy settings (e.g., how to create API keys)
  - **`userInstructions`**: Shown when users configure their personal settings (e.g., how to link their account)

  ### Updated Components

  - `StrategyConfigCard` now accepts an `instructions` prop and renders it before config sections
  - `StrategyCard` passes `adminInstructions` to `StrategyConfigCard`
  - `UserChannelCard` renders `userInstructions` when users need to connect

  ## New Telegram Notification Plugin

  Added `@checkstack/notification-telegram-backend` plugin for sending notifications via Telegram:

  - Uses [grammY](https://grammy.dev/) framework for Telegram Bot API integration
  - Sends messages with MarkdownV2 formatting and inline keyboard buttons for actions
  - Includes comprehensive admin instructions for bot setup via @BotFather
  - Includes user instructions for account linking

  ### Configuration

  Admins need to configure a Telegram Bot Token obtained from @BotFather.

  ### User Linking

  The strategy uses `contactResolution: { type: "custom" }` for Telegram Login Widget integration. Full frontend integration for the Login Widget is pending future work.

### Patch Changes

- eff5b4e: Add standalone maintenance scheduling plugin

  - New `@checkstack/maintenance-common` package with Zod schemas, permissions, oRPC contract, and extension slots
  - New `@checkstack/maintenance-backend` package with Drizzle schema, service, and oRPC router
  - New `@checkstack/maintenance-frontend` package with admin page and system detail panel
  - Shared `DateTimePicker` component added to `@checkstack/ui`
  - Database migrations for maintenances, maintenance_systems, and maintenance_updates tables
  - @checkstack/frontend-api@0.0.2
