---
title: "Frontend testing"
description: "Render frontend plugin pages as a persona, pin which persona may open which page, and run Playwright end-to-end tests signed in as each dev persona."
---

Frontend plugins render pages in unit tests with `renderPlugin` (see the last section) and use Playwright for end-to-end testing through the shared `@checkstack/test-utils-frontend` package. This page covers configuration, writing tests, and running them against your local dev servers.

## Set up the tests

Unit tests need a DOM. A `bunfig.toml` in the folder where `bun test` runs loads it before every test file (a scaffolded plugin has one next to its frontend code):

```toml
# bunfig.toml
[test]
preload = ["@checkstack/test-utils-frontend/setup"]
```

The preload also unmounts what each test rendered. Importing the setup at the top of a test file does that for the first file of a run only, so with more than one test file you need the preload.

To fill in a form, use `typeInto` from `@checkstack/test-utils-frontend` instead of a bare `fireEvent.change`. Under `bun test`, React does not see the change of a controlled field until the next key event, so the field shows the text while the form reports it as empty.

```tsx
typeInto({ element: view.getByLabelText(/^Name/), value: "First item" });
```

## E2E Testing with Playwright

For end-to-end testing of frontend plugins, use Playwright through the same `@checkstack/test-utils-frontend` package.

### Quick Setup

#### 1. Create playwright.config.ts

```typescript
import { createPlaywrightConfig } from "@checkstack/test-utils-frontend/playwright";

export default createPlaywrightConfig({
  baseURL: "http://localhost:5173",
});
```

#### 2. Create E2E Tests

Create an `e2e/` directory and add Playwright test files named `*.e2e.ts` (the scaffold's convention; `createPlaywrightConfig` also matches `*.spec.ts`):

> **Important:** Never name a plugin's E2E file `*.test.ts` or `*.spec.ts`: `bun test` would pick it up as a unit test. `*.e2e.ts` is skipped by `bun test`, the linter and the typechecker. `bun run test` also excludes `core/e2e`, so the platform's own `*.spec.ts` files never run in the unit lane.

```typescript
// e2e/login.e2e.ts
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

test.describe("Login Page", () => {
  test("should display the login page", async ({ page }) => {
    await page.goto("/auth/login");
    await expect(page.locator("h1")).toBeVisible();
  });
});
```

#### 3. Add Test Script

```json
{
  "scripts": {
    "test:e2e": "bunx playwright test"
  }
}
```

### The platform suite

The platform's own end-to-end suite lives in `core/e2e` (`@checkstack/e2e`) and runs against the real app with an admin session. CI runs it sharded; run it locally with:

```bash
bun run --filter @checkstack/e2e test:e2e
```

Its specs use the real Porcelain UI: assert on page titles, roles and accessible names (sentence-case labels such as "Health checks"), and navigate with current paths (`/systems`, `/health-checks`, `/settings/...`). Old paths still redirect, but a spec should not depend on that.

### Running E2E Tests

In your own plugin repository one command runs everything: the app on port 5173 and the API on 3000.

```bash
# Terminal 1
bun run dev

# Terminal 2, in packages/<your-plugin>
bun run test:e2e
```

In the Checkstack repository, start the two servers and then the tests:

```bash
# Terminal 1: Start backend
cd core/backend && bun run dev

# Terminal 2: Start frontend
cd core/frontend && bun run dev

# Terminal 3: Run E2E tests
cd plugins/your-plugin && bun run test:e2e
```

### Installing Playwright Browsers

On first run, install the required browsers:

```bash
bunx playwright install chromium
```

### Configuration Options

```typescript
createPlaywrightConfig({
  baseURL: "http://localhost:5173",  // Frontend URL
  testDir: "./e2e",                   // Test directory
  webServer: {                        // Optional: auto-start dev server
    command: "bun run dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
  },
});
```

### Best Practices

1. **Use flexible selectors** - Prefer `data-testid`, roles, or text content over CSS classes
2. **Test user workflows** - Focus on complete user journeys rather than individual elements
3. **Keep tests independent** - Each test should be able to run in isolation
4. **Use page objects** - For complex pages, extract common interactions into helpers

## Persona testing

`checkstack-dev --as <persona>` runs your plugin as one of four identities, each evaluated through the real authorization path (a seeded user with real role and team rows, never a mock). The same four personas back the tests below, so a unit test, a Playwright run and a manual session agree on who each persona is.

| Persona | Who it is |
| --- | --- |
| `admin` | Every access rule (the default) |
| `editor` | The Viewer role plus a team grant to create and edit, no global manage rule |
| `viewer` | Read-only global rules, no team |
| `guest` | Anonymous, signed out |

Three tools cover three levels. Use the cheapest one that can fail for the bug you fear.

| Level | Tool | Needs |
| --- | --- | --- |
| Which persona may open which page | `expectGateMatrix` | Nothing (a unit test) |
| One page as a persona, with mocked data | `renderPlugin({ as })` | A DOM (a unit test) |
| The real app signed in as a persona | `test.use({ persona })`, `asPersona`, `expectRoutePersonas` | A running dev server and Playwright |

### Pin the gate matrix without a browser

Every route, sidebar entry and settings section is guarded by one serializable `Gate`. `expectGateMatrix` resolves the routes of your plugin (its own routes and the ones synthesized from its settings pages and sections), evaluates each gate with `evaluateGate` for the caller facts each persona is seeded with (`devPersonaPrincipal`, built from the same seed the dev server writes), and compares the result with what you expect.

```tsx
// src/gates.test.tsx
import "@checkstack/test-utils-frontend/setup";
import { describe, it } from "bun:test";
import { expectGateMatrix } from "@checkstack/test-utils-frontend";
import { widgetsRoutes } from "@acme/widgets-common";
import widgetsPlugin from "./index";

describe("widgets gates", () => {
  it("pins who may open each page", () => {
    expectGateMatrix({
      plugin: widgetsPlugin,
      expected: {
        [widgetsRoutes.routes.home.id]: ["admin", "editor", "viewer"],
        // The editor has no global manage rule, only a team creator grant.
        [widgetsRoutes.routes.create.id]: ["admin", "editor"],
        [widgetsRoutes.routes.settings.id]: ["admin"],
        [widgetsRoutes.routes.status.id]: "everyone",
      },
      // Optional: the sidebar entries (listed routes) each persona sees.
      nav: { viewer: [widgetsRoutes.routes.home.id], guest: [] },
    });
  });
});
```

An audience is a list of personas or one of `"everyone"`, `"signed-in"` and `"nobody"`. Every route of the plugin must be listed (pass `exhaustive: false` to pin only some), so a new page cannot ship without a decision about who sees it. A mismatch reports every difference at once with the actual matrix:

```text
Gate matrix mismatch (1):
  - widgets.settings (/widgets/settings): viewer is denied, expected allowed

Actual matrix:
  route            admin  editor  viewer  guest
  widgets.home     yes    yes     yes     no
  widgets.create   yes    yes     no      no
  widgets.settings yes    no      no      no
```

The Viewer role of an instance is its `view` capability preset. With the default capabilities of `defineResource` that is every `read` rule, which is what the matrix assumes. A plugin that declares its own capabilities passes `viewerRules: [...]` (qualified rule ids) to say exactly what its Viewer preset holds. `guestRules` does the same for the Anonymous role (default: the rules marked `isPublic`), and `createCapableTypes` sets the resource types the editor's team may create (default: every team-scoped type your gates touch).

`buildGateMatrix` returns the same data without asserting (`rows[].verdicts[persona]`), and `diffGateMatrix` returns the difference lines, if you want your own assertion.

### Playwright fixtures

`@checkstack/test-utils-frontend/playwright` extends Playwright's `test` with a `persona` option. When you set it, the browser context is signed in as that persona before the first navigation by setting the dev persona cookie, the one the dev server's persona switcher sets, so the request is authorized by the real backend. Left unset, the context is untouched and the dev server's own persona (`checkstack-dev --as`, admin by default) applies. Playwright is an optional peer dependency and lives in this separate entry point, so unit tests never load it.

```typescript
// e2e/personas.e2e.ts
import {
  asPersona,
  expect,
  expectRoutePersonas,
  test,
} from "@checkstack/test-utils-frontend/playwright";
import { resolveRoute } from "@checkstack/common";
import { widgetsRoutes } from "@acme/widgets-common";

test.describe("as a viewer", () => {
  test.use({ persona: "viewer" });

  test("opens the page, then is turned away once signed out", async ({ page }) => {
    await page.goto(resolveRoute(widgetsRoutes.routes.home));
    await expect(page.getByRole("heading", { name: "Widgets" })).toBeVisible();

    // Switch mid-test: sets the cookie and reloads the page.
    await asPersona({ page, persona: "guest" });
    await expect(page.getByText("Access denied", { exact: true })).toBeVisible();
  });
});
```

`expectRoutePersonas` visits each route as each persona and asserts visible versus forbidden (the app's access-denied page, or a redirect away from the route), driven by an object shaped like the `expected` of `expectGateMatrix`. Keep that object in one module and import it from both the unit test and the e2e test, so the two layers cannot drift:

```typescript
// src/route-audiences.ts
import type { GateMatrixExpectation } from "@checkstack/test-utils-frontend";
import { widgetsRoutes } from "@acme/widgets-common";

export const routeAudiences = {
  [widgetsRoutes.routes.home.id]: ["admin", "editor", "viewer"],
  [widgetsRoutes.routes.create.id]: ["admin", "editor"],
} as const satisfies GateMatrixExpectation;
```

```typescript
// e2e/audiences.e2e.ts
import { expectRoutePersonas, test } from "@checkstack/test-utils-frontend/playwright";
import { widgetsRoutes } from "@acme/widgets-common";
import { routeAudiences } from "../src/route-audiences";

test("every persona sees the pages route-audiences.ts says it does", async ({ page }) => {
  await expectRoutePersonas({
    page,
    routes: [
      {
        route: widgetsRoutes.routes.home,
        ready: (p) => p.getByRole("heading", { name: "Widgets" }),
      },
      { route: widgetsRoutes.routes.create },
    ],
    expected: routeAudiences,
  });
});
```

`ready` names what proves the page rendered for a persona that may open it. Without it a page counts as visible once the network is idle and the app showed no access-denied page. A route with `:params` takes `params: { widgetId: "w1" }`.

Run the dev server first (`bun run dev` serves the app on `http://localhost:5173`), then `bun run test:e2e`. Dev auth is refused in production, so these tests only ever run against a dev server.

> [!TIP]
> Backend procedures have the matching tool: `callRouter` runs a procedure through the real middleware chain as a principal you choose. See [Backend utilities](/checkstack/developer-guide/testing/backend-utilities/).

## Component and page tests with renderPlugin

Unit tests for a frontend plugin render its route or extension with `renderPlugin` from `@checkstack/test-utils-frontend`. It mounts the page the way the app shell does: a real query client, router, API registry, `ConfirmProvider`, toasts, the text resolver and the gate evaluators. Only the network and the session are replaced, so queries, mutations, invalidation, loading and error states all run for real.

Import `@checkstack/test-utils-frontend/setup` first (it installs the DOM) and name the file `*.test.tsx`.

```tsx
import "@checkstack/test-utils-frontend/setup";
import { describe, it, expect } from "bun:test";
import {
  guestPersona,
  mockApi,
  renderPlugin,
  teamPersona,
} from "@checkstack/test-utils-frontend";
import { WidgetsApi, widgetResource, widgetsRoutes } from "@acme/widgets-common";
import widgetsPlugin from "./index";

const widgets = [
  { id: "w1", name: "Alpha" },
  { id: "w2", name: "Beta" },
];

describe("widgets page", () => {
  it("shows a team member only the rows their grant covers", async () => {
    const view = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetsRoutes.routes.home,
      as: teamPersona({
        rules: [widgetResource.rules.read.qualifiedId],
        roles: { [widgetResource.type]: "editor" },
        accessibleIds: { [widgetResource.type]: ["w1"] },
      }),
      apis: [mockApi(WidgetsApi, { listWidgets: async () => widgets })],
    });

    await view.findByText("Alpha");
    expect(view.queryByText("Delete Alpha")).not.toBeNull();
    expect(view.queryByText("Delete Beta")).toBeNull();
  });

  it("shows access denied to a guest without calling the backend", async () => {
    const view = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetsRoutes.routes.home,
      as: guestPersona(),
    });

    expect(view.accessDenied).toBe(true);
    expect(view.calls).toHaveLength(0);
  });
});
```

### Options

| Option | Meaning |
| --- | --- |
| `plugin` + `route` | Mount the page of that route behind its gate. `routeParams` and `search` fill the URL |
| `plugin` + `extension` | Mount an extension by its full id (`<pluginId>.<id>`) with `extensionProps` as slot context |
| `ui` | Mount any element under the same providers |
| `as` | The persona viewing it (default `adminPersona()`) |
| `apis` | `mockApi(Definition, { procedure })` implementations |
| `overrides` | `provideApi(ref, impl)` to replace a core API such as `authApiRef` |
| `text` | A custom text resolver for translatable labels |

Exactly one of `route`, `extension` or `ui` is required. A procedure the page calls but the test did not mock fails with an error naming the plugin and the procedure.

### Personas

A persona is the set of facts the shell derives from the session. Every gate (`useGateAccess`, `useProcedureAccess`, `useSurfaceAccess`, `useResourceAccess`, and the verdict behind every `useGatedQuery`) is answered from the contract metadata by the same evaluator the app uses (`planProcedureAccess` / `decideProcedureAccess` in `@checkstack/common`), so a persona can never admit or refuse a caller the real app treats differently. A signed-in persona also gets a session from the auth API (`auth.api`), so components that read the session (a tip) work without an override; a guest has none.

| Builder | Viewer |
| --- | --- |
| `adminPersona()` | Signed in, holds every rule |
| `userPersona({ rules })` | Signed in with these global rules |
| `teamPersona({ rules, roles, accessibleIds, manageableTypes, canCreate, manager })` | Team-scoped. `roles` is the role the team holds on some object of a type (`{ [widgetResource.type]: "viewer" }`), `accessibleIds` the objects, `manageableTypes` the types it may also create |
| `guestPersona()` | Not signed in |

The result adds `calls` (every procedure called, in order), `refetchAll()` (every read on screen asks again, as after a signal), `persona` and `accessDenied` to the Testing Library result.

### Test one control without a page

`createGateHarness` replaces the plugin clients and the access API of one component. Its verdicts come from the real contract, so the test fails when a button is gated on the wrong rule.

```tsx
import { mock } from "bun:test";
import * as frontendApi from "@checkstack/frontend-api";
import { createGateHarness } from "@checkstack/test-utils-frontend";

const harness = createGateHarness();
mock.module("@checkstack/frontend-api", () => ({
  ...frontendApi,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

harness.hold(["widget.item.manage"]); // the rules the caller holds
harness.setQueryData({ "widget.listItems": [] }); // what a query answers
// render, click, then read harness.calls
```

A component that shows the name of a definition renders "Unknown ..." in a test, because no plugin registered the name. `registerTestDisplayNames` registers names for the test and returns a function that removes them:

```ts
import { registerTestDisplayNames } from "@checkstack/test-utils-frontend";

const restore = registerTestDisplayNames({
  namespaces: {
    collector: { noun: "collector", names: { "healthcheck-http.request": "HTTP request" } },
  },
});
// render and assert
restore();
```

### Test the read states

Every surface that shows an empty state proves it never turns a failed or refused read into an all-clear (see [Query error vs empty](/checkstack/developer-guide/frontend/list-states/#query-error-vs-empty)). Cover three cases: a failed read shows the error state and NOT the empty text, a ready empty read shows the empty text, and a caller who may not call the procedure gets no section and no call.

```tsx
const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

it("shows a failed list as an error, never 'No widgets yet'", async () => {
  const view = await renderPlugin({
    ui: <WidgetList />,
    apis: [mockApi(WidgetsApi, { listWidgets: backendDown })],
  });
  expect(await view.findByText("Could not load the widgets.")).toBeTruthy();
  expect(view.queryByText("No widgets yet")).toBeNull();
});

it("never renders or calls for a caller without the read rule", async () => {
  const view = await renderPlugin({
    ui: <WidgetList />,
    as: userPersona({ rules: [] }),
    apis: [mockApi(WidgetsApi, { listWidgets: async () => [] })],
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(view.queryByText("No widgets yet")).toBeNull();
  expect(view.calls.filter((call) => call.procedure === "listWidgets")).toHaveLength(0);
});
```

Stories and static previews build a read with a fixed state with `staticRead` from `@checkstack/frontend-api`, for example `staticRead({ state: "error", error: new Error("backend down") })` or `staticRead({ state: "ready", data: [], scope: "visible" })`.
