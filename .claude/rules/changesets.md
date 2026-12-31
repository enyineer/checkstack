# Changesets

Create a changeset when you make changes that affect the functionality of packages or plugins:
- Bug fixes
- New features
- Breaking changes
- Performance improvements
- API changes

You typically **don't need** a changeset for:
- Documentation-only changes
- Test-only changes
- CI/build configuration changes
- Development tooling changes

Check the changesets documentation under .changeset/README.md if necessary.

## Versioning after 1.0

Checkstack follows semantic versioning from 1.0. A breaking change to a package
is a **major** bump of that package, never "minor plus a BREAKING note". The
changeset body lists every break under a `BREAKING CHANGES:` heading, one bullet
per change, naming what to do instead:

```md
---
"@checkstack/catalog-common": major
---

Remove the deprecated `listSystemsLegacy` export.

BREAKING CHANGES:
- `listSystemsLegacy` is removed from `catalogContract`. Use `listSystems`.
- `SystemSummarySchema.owner` is now required.
```

An RPC contract is the exception to "break = major": a breaking contract change
ships as a NEW contract version served next to the old one (see
`api-stability.md`), so the package bump is minor and the old version keeps
working. Deprecating a procedure is a minor bump.

Other bumps: bug fixes and performance work are patch; new features and
additive API changes are minor.

## Checks

- `bun run check:changesets` (`scripts/check-changesets.logic.ts`): a
  `BREAKING CHANGES:` heading requires a major bump of that package and a major
  bump requires the heading; the heading spelling is enforced; a changeset may
  never name `@checkstack/sdk`.
