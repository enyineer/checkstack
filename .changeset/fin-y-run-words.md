---
"@checkstack/ui": major
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-http-backend": patch
"@checkstack/healthcheck-browser-backend": patch
---

A failed run reads well everywhere.

- The system page says why a check failed in the words of its rule ("Status code is 503, not 200") instead of "Assertion failed: statusCode equals 200". Runs from before this release read the same way.
- Run details show readable names and values ("Kind of failure: Connection") without the stored field name, and long values wrap instead of being cut.
- `SelectTrigger` has `wrap`: a long value is shown in full on several lines.
- `SaveChangesButton` is the save button of an edit dialog. It is off and reads "No changes" until something changed.
- The note in the save bar of an editor is no longer cut on a phone.

BREAKING CHANGES:

- The confirmation action `update` is gone. Use `saveChanges`, whose button says "Save changes".
