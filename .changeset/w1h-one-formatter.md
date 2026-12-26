---
"@checkstack/ui": major
"@checkstack/common": minor
---

One way to write a time. "5 min ago" in tables and labels and "5 minutes ago" in sentences come from one formatter that never counts seconds, durations read "1 min 30 s" everywhere, file sizes say KB and MB, and every time follows the viewer's 12 or 24 hour clock, in charts and in the time field too.

New in `@checkstack/ui`: `OnOffBadge` (On or Off, never green), `NoValue` (a word, or a hyphen that a screen reader can read) and `formatMeasuredValue`. New in `@checkstack/common`: `GLOSSARY` with `forbiddenWordsIn`, `requiredMessage`, `loadErrorText`, and `MeasuredValue` with `measuredValueText` for a value that is stored with its type.

BREAKING CHANGES:
- `formatCompactAgo` and `formatCompactSpan` are gone from `@checkstack/ui`. Use `formatRelativeTime`, with `{ style: "long" }` in a sentence, or `formatDuration` for a length of time.
- `formatRelativeTime` takes `{ style, now }` as its options.
- `InstanceScopeBanner` is gone. Say in the text of the page that the numbers come from one server.
- The compact style of `formatDuration` writes "1 min 30 s", not "1m 30s".
