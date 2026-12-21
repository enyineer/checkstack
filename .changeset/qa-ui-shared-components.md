---
"@checkstack/ui": minor
"@checkstack/notification-frontend": patch
"@checkstack/frontend": patch
"@checkstack/frontend-api": patch
"@checkstack/slo-frontend": patch
---

Pre-1.0 visual QA fixes to the shared UI kit and shell.

Forms: the show/hide eye of a secret field is centered in the input (and uses the 16px icon like other in-input adornments); a stored secret's placeholder is just dots, the single helper line explains it; array rows are named by the singular noun ("Namespace 1", "Add namespace" instead of "Namespaces #1" / "Add item") with their Remove button inside the card; switch rows align label, description and toggle with the other fields; the required star sits next to the label everywhere; selects say "Select authentication protocol" instead of title-casing mid-sentence; "(stored in seconds)" is dropped from field descriptions; number hints never print the implicit 9,007,199,254,740,991 bound; acronyms in key-derived labels are cased right ("Local SIP port").

Editor pages: a pristine form no longer shows red "N to fix" badges (section headers and the index wait for the first edit or save attempt); the save bar is exactly as wide as the cards, puts the summary on its own row on a phone and the section header keeps its actions on the title row (icon-only on a phone, "Collapse" / "Expand").

Components: `SegmentedControl` keeps its natural width in a grid or column parent; `DialogHeader` is left-aligned on a phone and `DialogFooter` buttons have a gap; `ConfirmationModal` shows a check icon (not a warning triangle) for the `info` variant; `DurationInput` presets are 32px chips with full unit words and the echo is hidden when it only repeats the boxes; `Button` neutralizes a caller's `mr-2` icon margin so icon gaps are not doubled; `CountPill` shows one number when everything counted is a problem ("8", not "8/8"), explains itself on hover and accepts `problemNoun` / `totalNoun`; `TimeSeriesChart` reference lines and labels use `hsl(var(--x))` (they were invalid colors, so the SLO target line was invisible); `StatusUpdateTimeline` stacks the badge above the message on a phone and uses the shared date formatter; `DateTimePicker` orders its date fields by the viewer's locale; `LinksEditor` is titled "Links" and opens its add form on demand; `ResourcePicker` says "a user" / "an SLO" correctly; `NotFound` says "Page not found" and takes a `subject` ("System not found"); `.numeric` no longer turns zeros into slashed zeros in prose, and 12-hour times lose their leading zero.

`EmptyState` is the one empty-state pattern: it always shows an icon, takes a `reason` (why it is empty) next to `description` (what it is) and one primary action, and has an `embedded` mode for use inside an existing card.

Browser tab: pages built on `PageLayout` now name the tab ("Secrets · Checkstack") through the new `usePageTitle`, the base title is "Checkstack" (was "Checkstack Health Monitor"), and the live status prefix reads "Systems down · " instead of "(down) ".

Follow button: the instance-wide follow reads "Following everything" instead of "Following via Everything", and the header button uses the default 32px height and an outlined (not filled) not-yet-followed state so the page's create action stays the one primary button.

Follow-ups: `TimeSeriesChart` takes `maxValue` (100 for percentages) so an availability axis ends at 100% instead of 120%; the `DateTimePicker` clock follows the locale (12-hour with an AM/PM toggle in en-US) and its box, like `TimeOfDayInput`, uses the standard input surface; `Tabs` re-reveals the active tab once the overflow chevrons appear, with padding; the code editor's Expand button sits on its own row above the editor, and Monaco's overview-ruler bar and the touch keyboard glyph are gone; new `DialogCancel` (the one bordered Cancel), `RowActionMenu` ("..." menu; `RowAction` is a 40px target on a phone), `SchemaForm` `card` prop, `x-suggest` / key-inferred suggestions for time-zone and language fields; the run result header uses the shared status glyph + word and moves "Copy JSON" into a "..." menu; text-valued `KpiValue` / `StatTile` use the sans face; `MarkdownBlock` wraps long words and inline code.
