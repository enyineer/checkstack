---
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": minor
---

Unit-aware durations and labelled pickers in the automation editor.

- Delay, wait timeouts, dwells and rate windows use the shared `DurationInput` with quick picks and the schema's bounds, shown inline. Values are stored in the same shape as before (`delay.seconds`, `timeout_seconds`, `window.minutes`, the `for:` object); a templated dwell stays editable instead of being cleared.
- Every fixed-choice picker shows a sentence-case label instead of the stored value (repeat mode, condition kind, numeric operator, health status, rate re-fire, concurrency mode and scope).
- **Max concurrent runs** only appears for the parallel and queued modes.
- `@checkstack/automation-common` exports `AUTOMATION_DURATION_FIELDS`, the editor's storage unit, bounds and presets per duration field, checked against the definition schema by a test.
