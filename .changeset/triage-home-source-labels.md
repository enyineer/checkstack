---
"@checkstack/triage-frontend": patch
---

Home's "Not checked" note names each source with the label the backend sends (`sourceLabels` on `getIssues`), so a source from any plugin, including one installed at runtime, shows its registered title. The frontend's own list of other plugins' source ids is gone.
