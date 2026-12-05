---
"@checkstack/common": patch
"@checkstack/ai-backend": patch
---

Make `{{tool:...}}` placeholder matching linear-time. Placeholder names are now limited to tool-name characters (letters, digits, `.`, `_`, `-`, up to 200 characters), which removes a polynomial-backtracking (ReDoS) pattern flagged by CodeQL. Adds `replaceAiToolPlaceholders` to `@checkstack/common` as the single placeholder primitive; ai-backend and the `check:ai-surface` guard now use it instead of their own regex copies.
