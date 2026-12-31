---
"@checkstack/healthcheck-browser-backend": patch
"@checkstack/healthcheck-browser-frontend": patch
---

Browser checks can check that something appears 0 times, and binding a secret never changes another step.

- "Appears this many times" with 0 passes when nothing matches. Before, it failed because the element was not found.
- The name a step reads its secret under is applied when you leave the field, not while you type. A name another step reads as a different secret is refused with a message.
- A secret you pick before typing a name is kept, under a name Checkstack suggests.
- Renaming no longer leaves unused names behind.
- The review of an imported recording reports two fields that use one name for different secrets.
