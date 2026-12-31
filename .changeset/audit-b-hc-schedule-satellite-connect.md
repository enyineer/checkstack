---
"@checkstack/satellite-backend": patch
---

A satellite that connects while its checks cannot be read connects again and keeps the checks it has. Before, the connection stayed open without ever getting an answer.
