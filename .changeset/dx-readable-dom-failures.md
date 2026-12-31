---
"@checkstack/test-dom-setup": patch
"@checkstack/test-utils-frontend": patch
---

A failed assertion on a DOM element prints its markup. It used to print the whole React tree and document, which took seconds per attempt, so a `waitFor` that waits for an element to go away ran into the test timeout.
