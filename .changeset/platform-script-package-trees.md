---
"@checkstack/script-packages-backend": patch
"@checkstack/script-packages-common": patch
"@checkstack/satellite": patch
"@checkstack/satellite-backend": patch
---

Harden the use of installed script packages.

The editor's type lookup accepts package names only, and no longer caches an empty answer while an instance is still installing. A running script keeps its package tree when a new install finishes. A satellite installs only the package list that matches the install it asked for.
