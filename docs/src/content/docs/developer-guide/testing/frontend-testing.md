---
title: "Frontend testing"
description: "Render frontend plugin pages as a persona with renderPlugin, plus Playwright end-to-end setup, fixtures, and how to run the suite."
---

Frontend plugins render pages in unit tests with `renderPlugin` (see the last section) and use Playwright for end-to-end testing through the shared `@checkstack/test-utils-frontend` package. This page covers configuration, writing tests, and running them against your local dev servers.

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

Create an `e2e/` directory and add Playwright test files named `*.spec.ts`:

> **Important:** Never name an E2E file `*.test.ts`: `bun run test` would pick it up as a unit test. `bun run test` also excludes `core/e2e`, so the platform's own `*.spec.ts` files never run in the unit lane.

```typescript
// e2e/login.spec.ts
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

**Prerequisites:** Both frontend and backend dev servers must be running.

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
        manageableTypes: [widgetResource.type],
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

A persona is the set of facts the shell derives from the session. Every gate (`useGateAccess`, `useProcedureAccess`, `useSurfaceAccess`, `useResourceAccess`) is answered from the contract metadata by the same evaluators the app uses.

| Builder | Viewer |
| --- | --- |
| `adminPersona()` | Signed in, holds every rule |
| `userPersona({ rules })` | Signed in with these global rules |
| `teamPersona({ rules, manageableTypes, accessibleIds, canCreate, manager })` | Team-scoped: grants on specific objects and types |
| `guestPersona()` | Not signed in |

The result adds `calls` (every procedure called, in order), `queryClient`, `persona` and `accessDenied` to the Testing Library result.
