---
"@checkstack/common": patch
"@checkstack/ui": patch
---

Pin lucide-react in `@checkstack/common` to the exact version again (1.33.0). Its published icon-name type comes from lucide's icon list, so a range let external plugins resolve a newer lucide with renamed icons and fail to typecheck. A repo test now requires an exact pin. Also make the validator-loading test independent of which test loaded Ajv first.
