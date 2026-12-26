---
"@checkstack/incident-frontend": patch
---

The incident editor's Cancel now asks "Discard changes?" before leaving a form with unsaved changes. Going back in history skipped the prompt, so typed changes were lost without warning.
