---
"@checkstack/dev-server": patch
"@checkstack/backend": patch
"@checkstack/gitops-backend": patch
---

Security: raise vulnerable dependency floors flagged by `bun audit`.

- `vite` `^8.0.16` -> `^8.3.7` (critical, GHSA-p4f5-76q4-ffq7: a network-exposed Vite dev server permits remote code execution). `@checkstack/dev-server` runs Vite in plugin repos, so its consumers now resolve a patched release. The workspace frontends get the same floor (build tooling only).
- `semver` `^7.8.5` -> `^7.8.6` (moderate, GHSA-rfgr-cjwv-66j6: ReDoS in range parsing); the lockfile also moves Babel's `semver` 6.x copy to 6.3.2.
- `minimatch` `^11.0.8` -> `^11.0.10` (low, GHSA-3924-r96c-gp9w), as the direct `@checkstack/gitops-backend` range and the managed security override.
