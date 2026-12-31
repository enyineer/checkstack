---
"@checkstack/catalog-frontend": patch
"@checkstack/catalog-common": patch
---

The system page and the system preview now say when a source such as health
checks could not be read, instead of looking as if nothing were wrong. The AI
tool `catalog.getSystemSituation` tells the assistant to say the same.
