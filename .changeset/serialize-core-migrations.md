---
"@checkstack/backend": patch
---

Serialize the core database migrations across pods with a session advisory lock (the same mechanism the plugin migration chains already use). Pods that start together against one database no longer race the same pending core migration, so none of them dies on `relation "..." already exists` while another applies it.
