---
"@checkstack/test-dom-setup": patch
---

A failed assertion on a DOM element, such as `expect(element).toBeNull()`, prints the start of its HTML. It printed the DOM implementation and React's internals before: many megabytes, which could take longer than the test's time limit. A test that waits for an element to go away no longer times out on a busy machine.
