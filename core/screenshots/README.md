# @checkstack/screenshots

Private tooling that boots a throwaway Checkstack instance, seeds it and drives it with Playwright.

## The QA set (run before each release)

`SHOTS_SET=qa` takes every page, dialog and state for a visual review and writes them under
`SHOTS_QA_OUT` (default `.screenshots/qa`), grouped into areas A-J (see `src/capture/qa-areas.ts`).

```bash
SHOTS_SET=qa SHOTS_HOLD=1 SHOTS_QA_OUT=/tmp/qa bun --env-file=../../.env src/orchestrate.ts   # boot and hold
# in another shell, against the held instance (phases: pages, states, crawl, report)
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=pages bun --env-file=../../.env src/qa-capture-cli.ts
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=states bun --env-file=../../.env src/qa-capture-cli.ts
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=crawl bun --env-file=../../.env src/qa-capture-cli.ts
SHOTS_QA_OUT=/tmp/qa CHECKSTACK_SHOTS_PORT=3201 SHOTS_INSTANCE_NAMESPACE=shots-empty bun --env-file=../../.env src/qa-empty-cli.ts
SHOTS_QA_OUT=/tmp/qa bun --env-file=../../.env src/qa-report-cli.ts   # COVERAGE.md, ISSUES.json, MANIFEST.md
```

- Build the frontend, the public remotes and the docs first, like the `e2e_build` job in `pr-checks.yml`.
- `SHOTS_QA_ONLY` is a regex over `<area>/<name>` that retakes a subset and merges into the records.
- The route list comes from the code (`scripts/qa-route-inventory.ts`). `qa-report-cli.ts` exits 1 when a registered
  route (or a settings section / system tab) has no shot; `KNOWN_GAPS` in `qa-report.ts` lists the few that cannot
  be shot on the demo data, with the reason.
- `COVERAGE.md` also lists dialog, sheet, confirmation and menu components and whether a shot shows them.
- Storybook: `src/storybook-capture-cli.ts` (`SHOTS_SB_URL`, light and dark shots plus a contact sheet per component).
