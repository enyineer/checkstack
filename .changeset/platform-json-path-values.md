---
"@checkstack/common": patch
---

A JSONPath rule on a response that is a single value works: `$` returns the value, also `false`, `0` or `null`, and a deeper path finds nothing in it.
