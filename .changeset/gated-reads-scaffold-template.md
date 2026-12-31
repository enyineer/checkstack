---
"@checkstack/scripts": patch
---

The frontend plugin template reads its list with `useGatedQuery` and tells a failed read ("Could not load items") apart from an empty list, so a scaffolded plugin starts without a false all-clear.
