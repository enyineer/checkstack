---
"@checkstack/ui": minor
"@checkstack/healthcheck-frontend": patch
---

A save pressed while a form of the page is still loading waits for it. A quick click on "Create health check" could miss the empty URL, because the form of the check item was not there yet. Editor pages say so with the new `settling` prop of `EditorSaveBar` and `useSaveShortcut`.
