---
"@checkstack/scripts": major
---

Plugin scaffolding fixes and a smaller published CLI.

BREAKING CHANGES:
- The `checkstack-scripts` bin now only carries `plugin-pack`. `create`, `sync`, `generate`, `typecheck` and `lint` are removed (they only worked inside the monorepo, or were unimplemented). Use the root `bun run create` in the monorepo and `tsgo -b` / `eslint` directly.
- `core/scripts/src/sync.ts` is removed.
- `ScaffoldMode.location` is now a plain string; new `scaffoldPluginSet`, `writeMonorepoChangeset` and `FULL_PLUGIN_TYPES` exports.

Fixes:
- The per-package `.changeset/initial.md` templates (collapsed frontmatter that `changeset version` rejects) are gone; `bun run create` writes one root changeset.
- `plugin-metadata.ts`, `bunfig.toml`, `tsconfig.json`, `playwright.config.ts` and the node/react `package.json` templates are no longer reflowed into one line.
- `bun run create` scaffolds common + backend + frontend by default and accepts `--kind`, `--location`, `--description` and `--yes`. The backend `checkstack.bundle` lists only siblings that exist.
