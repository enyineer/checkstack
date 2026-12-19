---
"@checkstack/ui": minor
---

Make form alignment structural. Every single-line control (`Input`, the `Select` trigger, `NumberInput`, `DurationInput`, `TemplateValueInput`, `ResourcePicker`, `TimeOfDayInput`, `DateTimePicker`, `ColorPicker`) now shares one height (`controlHeight`), with `controlSize="sm"` as the dense variant on `Input`, `SelectTrigger` and `NumberInput`. New `FormGrid` lays `FormRow`s out on shared subgrid tracks (label line, hint, control, help or error), `FormRow` gains `icon`, `help`, `labelId` and `errorId` and a fixed-height label line, and `FormGridAction` puts a button on the control line. New `SuggestInput` is a free-text field with suggestions, the replacement for a native `<datalist>`.

BREAKING CHANGES:
- A control no longer accepts a height override that changes its box: remove `h-*` classes from `Input` / `SelectTrigger` and pass `controlSize="sm"` for the dense height.
- `ColorPicker` is now the shared control height (it was 40px).
