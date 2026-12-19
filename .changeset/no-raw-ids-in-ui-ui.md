---
"@checkstack/ui": minor
---

Add `IdText`, the sanctioned way to show a raw identifier (request id, trace id, client id) to the user. It renders a monospace `<code data-id-display>`, which the `checkstack/no-raw-id-display` lint rule reads as intentional and the E2E id-leak guard exempts. `CopyableValue` carries the same `data-id-display` marker. `EditorPage` and `ResultViewer` no longer fall back to an id as a label.
