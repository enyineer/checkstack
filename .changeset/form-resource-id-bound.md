---
"@checkstack/common": patch
---

`field.resource` ids are bounded like every other resource id (`MAX_RESOURCE_ID_CHARS`), so a contract built from a form with a resource picker passes the input-bounds check.
