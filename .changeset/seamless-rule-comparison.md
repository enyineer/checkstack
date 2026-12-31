---
"@checkstack/common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": patch
---

Health check rules written before 1.0 give the same result as before. 1.0 compares missing fields, `null`, lists and numeric text differently, so after an upgrade a healthy check could turn unhealthy, for example with "`$.error` is not fatal" on a response without `error`, or "`$.items[*].status` includes up".

- On the first start, every rule from before the upgrade is marked to keep its comparison (`legacyComparison`, healthcheck migration 0029). Its verdicts equal those of 0.149.0 for every operator and kind of value. A rule edited in a release candidate is left as it is.
- Changing a rule's field, path or condition moves it to the current comparison; so does one click under its More options.
- A Git manifest or API script that still sends the old rule keeps the comparison and the id of the stored one.
