---
"@checkstack/pluginmanager-frontend": patch
---

The uninstall dialog now keeps a plugin's data by default. "Drop Postgres schema(s)" and "Delete plugin configurations" start unticked, as the documentation describes, so reinstalling the same plugin brings its data and settings back. The choices also reset each time the dialog opens, so a deletion ticked for one plugin no longer carries over to the next.
