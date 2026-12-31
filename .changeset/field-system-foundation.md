---
"@checkstack/common": minor
"@checkstack/frontend-api": minor
"@checkstack/ui": minor
---

Add the shared field system for config forms.

- `@checkstack/common`: `field.*` builders (`text`, `textarea`, `number`, `percent`, `boolean`, `color`, `duration`, `enum`, `secret`, `code`, `keyValue`, `resource`, `options`, `custom`, `ui`) that attach labels, sections, More options, order, labelled enums, placeholders, examples and help to plain zod schemas; `defineForm` for sections and a summary line; duration helpers (`formatDuration`, `parseDurationLiteral`, `storedDurationToMs`, `msToStoredDuration`, ...) so `field.duration({ storedAs })` edits existing stored values without a data migration; `defineFieldKind`, `defineOptionsResolver`, `defineConfigRegistry` and the `registryConfig` contract marker.
- `@checkstack/frontend-api`: the typed, ranked `FieldRendererSlot` (`defineFieldRenderer`), the `OptionsResolverSlot` (`defineOptionsResolverExtension`) and `useOptionalApi`.
- `@checkstack/ui`: `SchemaForm` (error summary on submit, inline errors after the first submit then live, format errors on blur, sticky save bar, More options that lists changed values and opens on an error), the caller-scoped `ResourcePicker`, `FormHostProvider` for host values, and a unit-aware `DurationInput` with presets, a custom value and min/max validation. `DynamicForm` renders the new hints too and keeps its API.
