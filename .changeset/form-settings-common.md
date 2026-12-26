---
"@checkstack/common": minor
---

`field.duration` takes `integer: true` for a column that stores a whole number of seconds, minutes, hours or days, so the form and the API reject fractions with a readable message. `toJsonSchema` now keeps the field hints of a schema behind `z.preprocess` or `.pipe(...)`, so a field under a preprocessed object no longer loses its duration or enum labels.
