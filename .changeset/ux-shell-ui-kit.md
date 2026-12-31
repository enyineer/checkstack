---
"@checkstack/ui": minor
---

UI kit additions and fixes.

- `NavBadge`: the one sidebar count badge (status glyph plus count; a glyph on the rail).
- `Toggle` requires an accessible name by type; `CardTitle` takes `as`; `AccessDenied` takes `titleAs`; `useAnyModalOpen`.
- `Tabs` scroll sideways on a narrow screen (`scrollLeftToReveal`); `DialogFooter` is sticky.
- `ResourcePicker` placeholders use the right article ("Search for an environment").
- `DynamicForm` applies schema defaults only when a key is missing (it fired on key order alone and dirtied pristine editors); new `applySchemaDefaults`.
- `hexToHslTriple` and `hslTripleToHex` are exported.
