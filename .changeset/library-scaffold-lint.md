---
"@checkstack/scripts": patch
---

The `node` and `react` library scaffolds now declare `"checkstack": { "type": "tooling" }`, so a package created with `bun run create --kind node|react` passes `bun run lint` (`enforce-package-metadata`) instead of failing with a missing metadata block. A new test scaffolds both kinds and lints them.
