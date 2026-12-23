---
"@checkstack/ui": major
---

Every component of the UI kit uses the same prop name for the same thing: `ariaLabel`, `value` with `onValueChange`, `mode`, `pending`, `tone` with one exported `Tone` type, `size="md"` and `headingLevel`. The deep source paths have stable names. How the components look and behave does not change.

BREAKING CHANGES:

- The old prop names, prop values and type names are gone. Replace each with the 1.0 name from the table below.
- The compiler reports almost all of them. It accepts any attribute with a hyphen, so search by hand for `aria-label`, `aria-labelledby` and `aria-describedby` on the controls in the second row and write the `aria...` prop instead.
- "Nothing selected" is `null`. Compare with `null`, not with `undefined` or `""`.
- Import the Monaco Vite helper, the type generator, the fonts and the themes from the new paths in the last row.

| Topic | Before | 1.0 |
| --- | --- | --- |
| Name only a screen reader reads | `label` (`ClickableCard`, `HoverFlyout`, `ListView`, `LocaleTabs`, `MenuList`, `ProgressBar`, `SchemaViewer`, `SectionCardSkeletonRows`, `TableScroller`, `VirtualList`, `ChartNoData`), `srLabel` (`NoValue`), `accessibleLabel` (`StepBadgeDescription`), `scrollLabel` (`Table`) | `ariaLabel`, on `Table` `scrollAriaLabel` |
| ARIA props of the kit's own controls (`Toggle`, `NumberInput`, `DurationInput`, `ResourcePicker`, `TemplateValueInput`, `SectionCardRow`, `Spinner`) | `aria-label`, `aria-labelledby`, `aria-describedby` | `ariaLabel`, `ariaLabelledBy`, `ariaDescribedBy` |
| What a copy button copies | `label` (`CopyButton`, `CopyableValue`, `useCopyToClipboard`), `copyLabel` (`CodeBlock`) | `noun`, on `CodeBlock` `copyNoun` |
| A value goes out | `onChange` (`NumberInput`, `DurationInput`, `TimeOfDayInput`, `DateTimePicker`, `SuggestInput`, `ColorPicker`, `MarkdownEditor`, `CodeEditor`, `TemplateValueInput`, `ResourcePicker`, `KeyValueEditor`, `SecretEnvEditor`, `ContextSampleEditor`, `LocaleTabs`, `DynamicForm`, `SchemaForm`, `SchemaFormSections`, `MultiTypeEditorField`), `onSelect` (`ConnectorTypePicker`) | `onValueChange` |
| `ConnectorTypePicker`, the "Change" button | `onChange` | `onChangeClick` |
| `Tabs` | `activeTab`, `onTabChange` | `value`, `onValueChange` |
| `DateRangeFilter` | `onCustomChange` | `onCustomValueChange` |
| `Stepper`, `useStepList`, `ListSelection`, `StatTile` | `onStepSelect`, `onChange`, `onChange`, `onToggleExpand()` | `onActiveStepChange`, `onStepsChange`, `onSelectedChange`, `onExpandedChange(expanded)` |
| How many can be picked: `SegmentedControl` | `allowDeselect`, `multiple` | `mode="optional"`, `mode="multiple"` |
| `OptionCardGroup` | `mode="toggle"` with `values`, `onValuesChange` | `mode="multiple"` with `value`, `onValueChange` |
| `Accordion` | `type="single" collapsible`, `type="multiple"` | `mode="optional"`, `mode="multiple"` |
| `ResourcePicker`, `ScopedResourcePicker` | `multiple` | `mode="multiple"` |
| Nothing selected or entered (`Select`, `RadioGroup`, `OptionCardGroup`, `Accordion`, `NumberInput`, `DurationInput`, `TimeOfDayInput`) | `""` or `undefined` | `null` |
| An action runs | `isLoading` (`ConfirmationModal`), `saving` (`SchemaForm`, `SettingsForm`, `EditorSaveBar`), `busy` (`LinksEditor`), `running` (`ResultViewer`) | `pending` |
| `ConfirmationModal` | `isOpen`, `onClose`, `message`, `confirmText`, `cancelText`, `loadingText`, `variant` | `open`, `onOpenChange`, `description`, `confirmLabel`, `cancelLabel`, `pendingLabel`, `tone` |
| `useConfirm()` options | `runningLabel`, `variant` | `pendingLabel`, `tone` |
| `ShownOnceDialog` | `onClose` | `onOpenChange(open)` |
| Color by meaning: `Alert`, `Toast`, `useToast().show`, terminal entries | `variant` | `tone` |
| Tone words | `default`, `primary`; `ok`; `warn`, `degraded`; `down`, `error`, `destructive`; `unknown` | `neutral`; `success`; `warning`; `danger`; `muted` |
| `StatTile` delta, and its helper | `sentiment: "good"`, `deltaSentiment` | `tone: "success"`, `deltaTone` |
| Tone types | `AlertVariant`, `ChipTone`, `ProgressTone`, `SparklineTone`, `StatTileTone`, `ChartTooltipTone` | `Tone` |
| Not a tone | `Panel tone`, `Subheading tone`, `SectionCardMessage tone` | `surface`, `variant`, `kind` |
| Middle size | `size="default"`, `size="base"` | `size="md"` |
| `NumberInput` height | `size` | `controlSize` |
| Heading level | `Subheading level={3}`, `CardTitle as="h2"` | `headingLevel={3}`, `headingLevel={2}` |
| Import paths | `@checkstack/ui/src/vite-monaco`, `@checkstack/ui/src/components/CodeEditor/generateTypeDefinitions`, `@checkstack/ui/src/fonts.css`, `@checkstack/ui/src/themes.css` | `@checkstack/ui/host/vite-monaco` (for the platform only), `/type-definitions`, `/fonts.css`, `/themes.css` |
