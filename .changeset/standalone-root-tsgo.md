---
"@checkstack/scripts": patch
---

A standalone plugin scaffold installs `@typescript/native-preview`, so the `typecheck` script (`tsgo -b`) of its packages runs, and `plugin-pack --bundle` can typecheck them.
