---
"@checkstack/healthcheck-frontend": patch
---

The Monitors health-check summary counts paused checks the way the index does and reports systems forced Down by an incident ("1 system down"), so it no longer says "No checks failing" for a Down system. The system overview's check rows stack the strip under the name in narrow cards.
