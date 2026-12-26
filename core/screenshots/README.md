# @checkstack/screenshots

Private tooling that boots a throwaway Checkstack instance, seeds it and drives it with Playwright.

## The QA set (run before each release)

`SHOTS_SET=qa` takes every page, dialog and state for a visual review and writes them under
`SHOTS_QA_OUT` (default `.screenshots/qa`), grouped into areas A-J (see `src/capture/qa-areas.ts`).

```bash
SHOTS_SET=qa SHOTS_HOLD=1 SHOTS_QA_OUT=/tmp/qa bun --env-file=../../.env src/orchestrate.ts   # boot and hold
# in another shell, against the held instance (phases: pages, states, crawl, dialogs, flows, tour, extra, report)
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=pages bun --env-file=../../.env src/qa-capture-cli.ts
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=states bun --env-file=../../.env src/qa-capture-cli.ts
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=crawl bun --env-file=../../.env src/qa-capture-cli.ts
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=dialogs bun --env-file=../../.env src/qa-capture-cli.ts
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=flows bun --env-file=../../.env src/qa-capture-cli.ts
SHOTS_QA_OUT=/tmp/qa SHOTS_QA_PHASES=tour bun --env-file=../../.env src/qa-capture-cli.ts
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
  `SHOTS_SB_PHASES=stories,states` picks the plain stories, the hover, focus and open states, or both.

> [!CAUTION]
> The seed writes to the database in `DATABASE_URL`. Point the env file at a throwaway Postgres, never at the one you develop with.

The phases beyond the plain pages:

- `dialogs` (`qa-dialogs.ts`): opens every dialog, sheet, menu and picker through its real trigger. `qa-report-cli.ts`
  exits 1 when a component from the inventory has no shot. `KNOWN_UNREACHABLE_DIALOGS` is only for a component that no
  code path can open.
- `flows` (`qa-flows.ts`): states that need several steps or a special answer, such as test results, failed runs,
  keyboard focus, subscriber links and the assistant. It starts a small upstream (`seed/qa-fixture.ts`, port 3230) so
  checks fail and recover for real.
- Problem stories (`seed/qa-stories.ts`) and Backstage previews (`capture/qa-backstage.ts`) are built by the product's
  own code from made-up inputs, so their text is what people get. `qa-mocks.ts` answers what must not leave the machine:
  the AI provider, the npm registry and the browser runtime.
- `SHOTS_EMPTY_ONLY=onboarding` limits `qa-empty-cli.ts` to the first-run setup with its error and success.
