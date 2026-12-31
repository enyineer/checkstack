---
"@checkstack/backend": patch
---

Uninstalling a runtime plugin now removes its files from each instance's runtime plugin directory, and an install replaces a package's files instead of copying over them. Before, the old files stayed on disk and a later install of another version found them, skipped the install and loaded the old code. An install now also checks the version on disk against the installed version and reinstalls when they differ.

The uninstall dialog now counts the database schemas and settings rows by plugin id, the same way the deletion does. A three-package plugin showed three schemas to drop, but only has one.
