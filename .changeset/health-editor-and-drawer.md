---
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-common": minor
---

- A failed retention write of a system stays staged, so saving again retries it.
- Picking two check types quickly ends on the last one, and a failed pick shows an error.
- The result of "Run again" is shown only for the run it was made from.
- The charts of the "No environment" slice show only runs without an environment, and the expected band follows the environment.
