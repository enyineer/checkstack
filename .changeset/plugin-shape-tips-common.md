---
"@checkstack/tips-common": major
---

Remove `tourChaptersExtension`. Declare the tour on the plugin instead.

BREAKING CHANGES:
- `tourChaptersExtension` is removed. Use `tour: { contribution, stepDone? }` on `createFrontendPlugin`; `TourChaptersSlot` stays for readers.
