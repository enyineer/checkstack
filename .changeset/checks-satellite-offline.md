---
"@checkstack/satellite": patch
---

A satellite keeps running its checks while the core is unreachable and sends the results after it reconnects. Only checks that need a secret from the core wait for the connection.
