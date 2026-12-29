---
"@checkstack/frontend": patch
---

Open pages keep refreshing on installations with very many health check runs. Before, a steady stream of runs could keep a health check or system page on its old state while it was marked as live.
