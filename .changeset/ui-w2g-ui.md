---
"@checkstack/ui": major
"@checkstack/test-utils-frontend": minor
---

`Tabs` and `CountPill` can say what they count: `problemWord` shows "54 errors", `totalNoun` explains a plain total. `ShownOnceDialog` is wide when it holds snippets.

`TestGlobalScope` in `@checkstack/test-utils-frontend` gives a page under test the time range and environment of the top bar.

BREAKING CHANGES:

- `DateRangeFilter` is one list with the ranges and the words of the top bar ("Last 24 hours"), plus a range of your own. `PRESETS`, `detectPreset` and `getPresetRange` use the short ids of those ranges, and `DateRangePreset` holds only the ranges code names itself.
