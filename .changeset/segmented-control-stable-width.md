---
"@checkstack/ui": patch
---

Selecting an option no longer changes a selection control's size, so nothing around it reflows. The Backstage "Links" card's "Claimed by annotation | Suggested | Rejected" switch jumped between its own row and the title's row because the selected segment was bold (and so wider) and the section header wrapped at that width.

- `SegmentedControl`, `Tabs`, `DurationInput` presets and `Stepper` (titles and indicators) keep one font weight in every state; selection is shown by fill, colour, underline or border colour only.
- `DataTableFilterBar` pills: unselected pills carry a transparent 1px border, so selecting one no longer widens it by 2px.
- `SettingsSection` header: the title block has a fixed 16rem flex basis, so whether the actions share the title's row depends only on the card width, not on the description length or the actions' content.
- New guard `selection-stable-size.test.tsx` (with `sizeAffectingClassDiff`) asserts that selecting an option adds or removes no font-weight, padding, margin, border-width, text-size or size utility in any of these controls.
