import { devices } from "@playwright/test";
import { createPlaywrightConfig } from "@checkstack/test-utils-frontend/playwright";
import {
  ADMIN_STORAGE_STATE,
  MEMBER_STORAGE_STATE,
} from "./tests/support/auth";
import { SPEECH_FIXTURE_PORT } from "./tests/support/speech-fixture";
import { UPDATES_STUB_URL } from "./tests/support/updates-stub";
import { projectsOfPart } from "./e2e-part.logic";

/**
 * App-wide end-to-end tests (authenticated), BOOT-ONCE model.
 *
 * The harness boots its OWN backend on port 3100 via `scripts/start-e2e-server.ts`
 * exactly ONCE per run (resets a dedicated `checkstack_e2e` DB, runs real
 * better-auth, serves the built SPA + docs same-origin). All specs then run
 * against that single backend, in PARALLEL (`workers`), instead of the old
 * model that rebooted the backend + reset the DB per spec file.
 *
 * That works because every spec is DATA-ISOLATED: it namespaces the entities it
 * creates (unique suffix) and never asserts global/whole-DB state. So parallel
 * specs don't collide, and an in-process retry just re-creates its own
 * namespaced data on the shared DB - retries are safe again (no per-file reboot
 * needed).
 *
 * Projects / ordering (Playwright project dependencies enforce the order):
 *  - `setup-admin` (auth.setup.ts): first-run onboarding, persists the admin
 *    session. `setup-member` self-registers a non-admin for the permissions spec.
 *  - `empty-state` (`*.empty.spec.ts`): the onboarding / "fresh install" /
 *    empty-state assertions. They depend on a PRISTINE DB, so they run AFTER
 *    onboarding but BEFORE any data spec (the `chromium` project depends on this
 *    project), and they create nothing - keeping the DB pristine through this
 *    phase.
 *  - `chromium`: every data-isolated `*.spec.ts` (except setup / permissions /
 *    *.empty), run in parallel as the admin, AFTER `empty-state`.
 *  - `member`: the permissions spec as the non-admin.
 *
 * CI shards with Playwright's native `--shard=i/N` (see the e2e workflow); each
 * shard boots once and runs its slice in parallel. Playwright never splits a
 * project that another one depends on, so CI sets `CHECKSTACK_E2E_PART`:
 * `parallel` leaves out the `global-state` projects (which wait for `chromium`),
 * and one more leg runs `global-state` alone. Unset runs everything in order.
 *
 * Lower-level entrypoints (Postgres + build already provided):
 *  - `bun run test:e2e:file` (`playwright test`) - run a single spec.
 */
/**
 * The e2e backend's port: 3100 unless `CHECKSTACK_E2E_PORT` says otherwise, so
 * a second instance (another worktree, a parallel run) can run the suite next
 * to one already on 3100. `start-e2e-server.ts` reads the same variable.
 */
const E2E_PORT = process.env.CHECKSTACK_E2E_PORT ?? "3100";

/**
 * Point the update check at the spec's local stub (see
 * `tests/support/updates-stub.ts`) so no e2e run ever reaches GitHub. Set here,
 * before the webServer spawns, so the backend inherits it.
 */
process.env.CHECKSTACK_UPDATE_CHECK_URL = UPDATES_STUB_URL;

/**
 * The speech library's test-only fixture entries (a tiny pinned archive served
 * by `tests/support/speech-fixture.ts`) are registered only when this port is
 * set, and never in production. Set before the webServer spawns.
 */
process.env.CHECKSTACK_SPEECH_FIXTURE_PORT = String(SPEECH_FIXTURE_PORT);

/**
 * Specs that change platform-wide state other specs depend on. `storage.spec`
 * selects the adapter for the LARGE size class; the voice and settings specs
 * assume none is selected. `visitor-access.spec` closes everything for people
 * who are not signed in, which every spec with a visitor would notice.
 */
const GLOBAL_STATE_SPECS =
  /(storage|visitor-access|voice-provider-problem)\.spec\.ts$/;

/**
 * Runs after every other admin spec and fails when one of them left a
 * platform-wide singleton configured. Each spec that sets one must restore it
 * (storage.spec and voice-speech-library.spec do), so no spec's result depends
 * on file order; this is the check that keeps the next such spec honest.
 */
const GLOBAL_STATE_GUARD = /global-state-restored\.spec\.ts$/;

export default createPlaywrightConfig({
  baseURL: `http://localhost:${E2E_PORT}`,
  testDir: "./tests",
  overrides: {
    /**
     * Playwright's default expect timeout is 5s, which is too tight for this
     * suite: specs run fully parallel against ONE shared backend, so a create
     * round-trip plus the list refetch behind it routinely exceeds 5s under
     * worker contention. Assertions written as "the row appears" / "the dialog
     * closes" then fail with nothing wrong.
     *
     * This does not weaken anything - a genuinely broken assertion still fails,
     * just later. It only stops a slow-but-correct app from reading as a
     * failure. Individual assertions still override it where they need longer
     * (navigation, a 60s grant propagation).
     */
    expect: { timeout: 15_000 },
    // A test walks through several pages, and each step may wait up to 30s for
    // its page. Playwright's default of 30s for the WHOLE test would make those
    // budgets meaningless: a busy machine failed tests in which every step was
    // within its limit.
    timeout: 120_000,
    // Specs are data-isolated, so a retry safely re-creates its own namespaced
    // data on the shared DB - normal in-process retries are fine again.
    retries: process.env.CI ? 2 : 0,
    // Parallel across the single shared backend - the whole point of boot-once.
    fullyParallel: true,
    workers: process.env.CHECKSTACK_E2E_WORKERS
      ? Number(process.env.CHECKSTACK_E2E_WORKERS)
      : process.env.CI
        ? 4
        : undefined,
    projects: projectsOfPart({ part: process.env.CHECKSTACK_E2E_PART, projects: [
      {
        name: "setup-admin",
        // Anchored to the file name: a sibling like `goalert-auth.setup.ts`
        // must not match and race the admin onboarding.
        testMatch: /(?:^|[\\/])auth\.setup\.ts$/,
        use: { ...devices["Desktop Chrome"] },
      },
      {
        // Self-registers a non-admin AFTER the admin exists.
        name: "setup-member",
        testMatch: /(?:^|[\\/])member\.setup\.ts$/,
        use: { ...devices["Desktop Chrome"] },
        dependencies: ["setup-admin"],
      },
      {
        // Onboarding / empty-state assertions: need a PRISTINE DB, so they run
        // after onboarding and before any data spec (chromium depends on this).
        // These specs create nothing, leaving the DB pristine through the phase.
        name: "empty-state",
        testMatch: /\.empty\.spec\.ts$/,
        use: {
          ...devices["Desktop Chrome"],
          storageState: ADMIN_STORAGE_STATE,
        },
        dependencies: ["setup-admin"],
      },
      {
        // Every data-isolated spec, parallel, as the admin, AFTER the pristine
        // empty-state phase has finished.
        name: "chromium",
        testIgnore: [
          /\.setup\.ts$/,
          /permissions\.spec\.ts$/,
          /\.empty\.spec\.ts$/,
          GLOBAL_STATE_SPECS,
          GLOBAL_STATE_GUARD,
        ],
        use: {
          ...devices["Desktop Chrome"],
          storageState: ADMIN_STORAGE_STATE,
        },
        dependencies: ["empty-state"],
      },
      {
        // Specs that write a platform-wide singleton other specs read or assume
        // unset (the large-file storage class): they run AFTER the parallel
        // phase, never beside it.
        name: "global-state",
        testMatch: GLOBAL_STATE_SPECS,
        use: {
          ...devices["Desktop Chrome"],
          storageState: ADMIN_STORAGE_STATE,
        },
        dependencies: ["chromium"],
      },
      {
        name: "global-state-guard",
        testMatch: GLOBAL_STATE_GUARD,
        use: {
          ...devices["Desktop Chrome"],
          storageState: ADMIN_STORAGE_STATE,
        },
        dependencies: ["chromium", "global-state"],
      },
      {
        // Non-admin actor: the permissions spec with the member's session.
        name: "member",
        testMatch: /permissions\.spec\.ts$/,
        use: {
          ...devices["Desktop Chrome"],
          storageState: MEMBER_STORAGE_STATE,
        },
        dependencies: ["setup-member"],
      },
    ] }),
    webServer: {
      command: "bun --env-file=.env core/e2e/scripts/start-e2e-server.ts",
      cwd: "../../",
      url: `http://localhost:${E2E_PORT}/.checkstack/ready`,
      timeout: 180_000,
      reuseExistingServer: false,
    },
  },
});
