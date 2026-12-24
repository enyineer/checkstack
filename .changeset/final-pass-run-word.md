---
"@checkstack/healthcheck-common": patch
"@checkstack/triage-frontend": patch
---

A run and Home say what happened when an answer is missing.

- A health check run whose request got no answer says "Could not complete" on its own page too. Before, the list said so and the page said "Failed".
- Home no longer shows a loading placeholder next to its title after its data could not be loaded.
