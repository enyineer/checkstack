---
title: "Frontend testing"
description: "Playwright end-to-end test setup, fixtures, and how to run the suite locally."
---

Frontend plugins use Playwright for end-to-end testing through the shared `@checkstack/test-utils-frontend` package. This page covers configuration, writing tests, and running them against your local dev servers.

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
