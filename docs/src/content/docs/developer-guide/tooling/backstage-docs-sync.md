---
title: "Backstage plugin docs sync"
description: "How the docs site pulls the Backstage plugin documentation from its own repository at a pinned commit, and how a workflow keeps the pin current."
---

The documentation for the Checkstack Backstage plugins is written next to the code, in the `docs/` folder of [enyineer/checkstack-backstage](https://github.com/enyineer/checkstack-backstage). The docs site publishes it as the "Backstage plugin" group under Developer guide > Integrations, so readers find setup and reference in one place. This page explains how the pages get into the build and how the pinned version is updated.

## How the pages are pulled

Every docs build and dev run starts with `scripts/sync-backstage-docs.ts`, wired as the `prebuild` and `predev` scripts of the docs package. It:

1. Reads the pin from `docs/backstage-docs.lock.json`.
2. Downloads `https://codeload.github.com/<repository>/tar.gz/<ref>` and extracts only the flat `docs/*.md` and `docs/*.mdx` files.
3. Validates every page (see below). The sync exits non-zero and lists every problem; nothing is written when a page is invalid.
4. Replaces the generated folder `docs/src/content/docs/developer-guide/integrations/backstage-plugin/` with the pages.

The generated folder and the download cache (`docs/.cache/backstage-docs/<sha>/`) are gitignored. Never commit them and never edit the pages in this repository; change them in the plugin repository. A cached sha is not downloaded again, so repeated and offline builds at the same pin work.

`bun run generate:docs-index` and `bun run generate:docs-index:check` run the sync first, so the AI docs index includes the plugin pages. The index stays deterministic because the pin is a commit sha.

## The pin file

```json
{
  "repository": "enyineer/checkstack-backstage",
  "ref": "0123456789abcdef0123456789abcdef01234567",
  "release": "@checkstack/backstage-plugin-backend@0.2.0"
}
```

`ref` must be a full 40-character commit sha. Branches and tags are refused, so a build can never pick up unreviewed documentation. `release` is the release tag the sha belongs to, or `null`.

## Rules every page must follow

The sync enforces the same rules as the rest of the docs:

- Frontmatter has `title`, `description` (under 160 characters) and `sidebar.order`.
- No em-dashes or en-dashes, and no code fence without a language.
- No relative links. Pages link each other and Checkstack pages with absolute `/checkstack/<section>/<slug>/` links, and every such link must resolve to a synced page or an existing Checkstack page.
- `index.md` exists; it is the landing page.

## Working on the docs locally

Copy from a local checkout of the plugin repository instead of downloading:

```bash
CHECKSTACK_BACKSTAGE_DOCS_DIR=/abs/path/to/checkstack-backstage/docs bun run docs:sync-backstage
CHECKSTACK_BACKSTAGE_DOCS_DIR=/abs/path/to/checkstack-backstage/docs bun run --filter '@checkstack/docs' dev
```

> [!NOTE]
> The override applies to the `dev` and `build` runs too, because they call the same script. Unset it to return to the pinned version.

## Automatic pin updates

The [`sync-backstage-docs.yml`](https://github.com/enyineer/checkstack/blob/main/.github/workflows/sync-backstage-docs.yml) workflow keeps the pin current. It runs daily, on manual dispatch (optionally with an explicit `ref`) and on a `backstage-docs-released` repository dispatch event.

By default it resolves the commit of the latest GitHub Release of the plugin repository, so the published docs match what is on npm. When that commit differs from the pin, the workflow:

1. Updates the lock file and runs the sync. A validation failure fails the workflow; no pull request is opened with broken docs.
2. Regenerates the AI docs index and adds a patch changeset for `@checkstack/ai-backend`.
3. Opens or updates the pull request on the branch `chore/backstage-docs-sync`.

Merging the pull request redeploys the docs site, because the lock file lives under `docs/`.

To trigger an update from the plugin repository after a release, send a `repository_dispatch` event with type `backstage-docs-released` to this repository. The payload may carry a `ref` (a full commit sha) in `client_payload`.
