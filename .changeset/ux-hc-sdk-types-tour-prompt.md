---
"@checkstack/script-packages-frontend": patch
"@checkstack/tips-frontend": patch
---

Fewer requests in the health-check editor, and the tour prompt no longer covers sticky action bars on phones.

- The SDK types bundle for the script editor is fetched once per tab and shared by every editor on the page (the health-check editor fetched it four times).
- On small screens the "New for you" tour prompt sits under the app header instead of over the bottom, where the health-check editor keeps its Test, Discard and Save bar.
