---
"@checkstack/ui": minor
"@checkstack/healthcheck-frontend": patch
"@checkstack/voice-frontend": patch
"@checkstack/automation-frontend": patch
---

Some fields changed what you typed while you typed it:

- The value of a health rule takes decimals. Typing 99.9 stored 999.
- The phrases of a spoken answer can hold spaces and commas.
- A numeric condition of an automation stays "below" while you replace its number.

`useTextDraft` keeps the typed text of an input whose stored value is a number or a list.
