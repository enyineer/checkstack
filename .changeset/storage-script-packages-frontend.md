---
"@checkstack/script-packages-frontend": major
---

The Script packages page no longer manages storage.

BREAKING CHANGES:

- Removed the "Storage backend" selector, the migrate flow and the "Storage cleanup" panel from Settings > Platform > Script packages. Under Advanced, "Where archives are stored" shows the adapter and size of the archives and links to Settings > Platform > Storage, where adapters, moves and clean-up are managed.
