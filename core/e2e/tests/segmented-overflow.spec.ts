import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Layout guard for a whole bug class: a group of options (a SegmentedControl,
 * a tab list) wider than its container used to run past its card and the
 * screen edge on a phone, leaving the last options unreachable (the profile
 * page's "Connect an AI agent" card showed "Claude Code / opencode / Codex /
 * VS Code / Claude app ..." running off-screen).
 *
 * At a phone (375x812) and a tablet (768x1024) viewport this visits pages that
 * render segmented controls and tab lists and asserts, with retrying
 * assertions only:
 *  - the document is never wider than the viewport;
 *  - every `[role=group]` and `[role=tablist]` ends inside its closest
 *    bordered card or dialog;
 *  - a group that clips (overflow hidden) never hides content, and only a
 *    horizontally scrollable element (the tab strip) may be wider than its box.
 *
 * The shell is judged in the state a real instance is in, not an empty one: the
 * run creates an environment (the top bar then shows its environment picker next
 * to the time range, the widest the bar gets on a phone) and a log, metric and
 * trace stream with data in each, so the Signals pages render their populated
 * tables and charts (long names and unbroken tokens included).
 */
const NAV_TIMEOUT = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const VIEWPORTS = [
  { name: "small phone", width: 320, height: 640 },
  { name: "android phone", width: 360, height: 800 },
  { name: "phone", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
] as const;

async function orpc<T = Record<string, unknown>>({
  request,
  procedure,
  input,
}: {
  request: APIRequestContext;
  procedure: string;
  input: unknown;
}): Promise<T> {
  const res = await request.post(`/api/${procedure}`, { data: { json: input } });
  expect(
    res.ok(),
    `${procedure} failed: HTTP ${res.status()} ${await res.text().catch(() => "")}`,
  ).toBeTruthy();
  const body = (await res.json()) as { json?: T };
  return (body.json ?? body) as T;
}


const LONG_TOKEN = `unbroken-token-${"x".repeat(90)}-${NS}`;
const SEEDED_METRIC = `queue_depth_${NS.replaceAll("-", "_")}`;
const SEEDED_SPAN = `GET /checkout/${NS}`;
const LONG_STREAM_NAME = `Overflow guard ${NS} with a deliberately long stream name that must wrap`;
const hex = (length: number) =>
  [...crypto.getRandomValues(new Uint8Array(length / 2))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

interface Seeded {
  environmentId: string;
  streams: { procedure: string; id: string }[];
  sourceIds: string[];
}

/**
 * Creates the state described in the file header and ships one batch into each
 * stream through a push source, the way a real shipper does.
 */
async function seedSignals({
  request,
}: {
  request: APIRequestContext;
}): Promise<Seeded> {
  const environment = await orpc<{ id: string }>({
    request,
    procedure: "catalog/createEnvironment",
    input: { name: `Overflow env ${NS}` },
  });
  const seeded: Seeded = {
    environmentId: environment.id,
    streams: [],
    sourceIds: [],
  };
  const kinds = [
    {
      plugin: "logstream",
      signal: "logs",
      bodies: () => ({
        path: "/api/logstream/ingest",
        contentType: "application/x-ndjson",
        body: [
          { level: "error", message: `payment failed ${LONG_TOKEN}`, service: `checkout-service-with-a-long-name-${NS}` },
          { level: "info", message: "checkout ok", service: "checkout" },
          { level: "warn", message: "retrying upstream call", service: "gateway" },
        ]
          .map((line) => JSON.stringify(line))
          .join("\n"),
      }),
    },
    {
      plugin: "metricstream",
      signal: "metrics",
      bodies: () => ({
        path: "/api/metricstream/ingest",
        contentType: "application/json",
        body: JSON.stringify([
          { name: SEEDED_METRIC, type: "gauge", value: 42, labels: { queue: "emails" } },
          { name: SEEDED_METRIC, type: "gauge", value: 17, labels: { queue: "sms" } },
        ]),
      }),
    },
    {
      plugin: "tracestream",
      signal: "traces",
      bodies: () => {
        const traceId = hex(32);
        const start = Date.now() - 60_000;
        return {
          path: "/api/tracestream/ingest",
          contentType: "application/json",
          body: JSON.stringify([
            { traceId, spanId: hex(16), name: SEEDED_SPAN, serviceName: `checkout-service-with-a-long-name-${NS}`, startTs: new Date(start).toISOString(), durationMs: 120, statusCode: "error" },
            { traceId, spanId: hex(16), name: "SELECT orders", serviceName: "orders-db", startTs: new Date(start + 10).toISOString(), durationMs: 40 },
          ]),
        };
      },
    },
  ] as const;
  for (const kind of kinds) {
    const stream = await orpc<{ id: string }>({
      request,
      procedure: `${kind.plugin}/createStream`,
      input: { name: `${LONG_STREAM_NAME} (${kind.signal})`, environmentId: environment.id },
    });
    seeded.streams.push({ procedure: `${kind.plugin}/deleteStream`, id: stream.id });
    const source = await orpc<{ id: string; push?: { token: string } }>({
      request,
      procedure: "telemetry/createSource",
      input: {
        sourceTypeId: `${kind.plugin}.push`,
        name: `Overflow source ${kind.signal} ${NS}`,
        config: {},
        bindings: [{ signal: kind.signal, streamId: stream.id }],
      },
    });
    seeded.sourceIds.push(source.id);
    const token = source.push?.token;
    expect(token, `${kind.plugin} push token`).toBeTruthy();
    const { path, contentType, body } = kind.bodies();
    await expect(async () => {
      const res = await request.post(path, {
        headers: { Authorization: `Bearer ${token}`, "Content-Type": contentType },
        data: body,
      });
      expect(res.status(), `${path}: ${await res.text().catch(() => "")}`).toBeLessThan(300);
    }).toPass({ timeout: 30_000 });
  }
  return seeded;
}

async function removeSeeded({
  request,
  seeded,
}: {
  request: APIRequestContext;
  seeded: Seeded;
}): Promise<void> {
  for (const id of seeded.sourceIds) {
    await orpc({ request, procedure: "telemetry/deleteSource", input: { id } });
  }
  for (const stream of seeded.streams) {
    await orpc({ request, procedure: stream.procedure, input: { id: stream.id } });
  }
  await orpc({
    request,
    procedure: "catalog/deleteEnvironment",
    input: { environmentId: seeded.environmentId },
  });
}

interface GuardedPage {
  name: string;
  path: string;
  /** Something that proves the page rendered before the layout is judged. */
  ready: (page: Page) => Promise<void>;
  /** Extra setup after load, e.g. opening a dialog. */
  prepare?: (page: Page) => Promise<void>;
  /** The control this page is here to cover must exist (guards a vacuous pass). */
  expectGroup?: string;
}

const heading = (page: Page) =>
  expect(page.getByRole("heading").first()).toBeVisible({ timeout: NAV_TIMEOUT });

const PAGES: readonly GuardedPage[] = [
  {
    name: "profile (Connect an AI agent)",
    path: "/settings/profile",
    ready: async (page) => {
      await expect(page.getByText("Connect an AI agent").first()).toBeVisible({
        timeout: NAV_TIMEOUT,
      });
    },
    expectGroup: "Client",
  },
  { name: "home", path: "/", ready: heading },
  { name: "settings", path: "/settings", ready: heading },
  { name: "health check editor", path: "/health-checks/new", ready: heading },
  { name: "health checks", path: "/health-checks", ready: heading },
  { name: "signals: logs", path: "/signals", ready: heading },
  { name: "signals: metrics", path: "/signals/metrics", ready: heading },
  { name: "signals: traces", path: "/signals/traces", ready: heading },
  {
    name: "signals: logs (populated)",
    path: "/signals",
    ready: async (page) => {
      await expect(page.getByText(LONG_TOKEN).first()).toBeVisible({
        timeout: NAV_TIMEOUT,
      });
    },
  },
  {
    name: "signals: metrics (populated)",
    path: "/signals/metrics",
    ready: async (page) => {
      await expect(page.getByText(SEEDED_METRIC).first()).toBeVisible({
        timeout: NAV_TIMEOUT,
      });
    },
  },
  {
    name: "signals: traces (populated)",
    path: "/signals/traces",
    ready: async (page) => {
      // The table and the phone cards both render the span; only one is visible.
      await expect(
        page.getByText(SEEDED_SPAN).locator("visible=true").first(),
      ).toBeVisible({
        timeout: NAV_TIMEOUT,
      });
    },
  },
  {
    name: "satellite setup dialog",
    path: "/settings/satellites",
    ready: heading,
    prepare: async (page) => {
      await page
        .getByRole("button", { name: "New satellite", exact: true })
        .first()
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible({ timeout: NAV_TIMEOUT });
      // The deploy command, with the image choice, shows once it is created.
      await dialog.getByLabel("Name").fill(`Overflow ${NS}-${crypto.randomUUID().slice(0, 4)}`);
      await dialog.getByLabel("Region").fill("eu-west-1");
      await dialog
        .getByRole("button", { name: "Create satellite", exact: true })
        .click();
      await expect(
        dialog.getByRole("heading", { name: "Copy your satellite token now" }),
      ).toBeVisible({ timeout: NAV_TIMEOUT });
    },
    expectGroup: "Satellite image",
  },
];

/**
 * Runs in the page: returns one message per violation. Playwright serializes
 * this function alone, so every helper lives inside it.
 */
/* eslint-disable unicorn/consistent-function-scoping -- serialized into the page alone: helpers must live inside */
function findOverflowViolations(): string[] {
  const violations: string[] = [];
  const TOLERANCE = 1;
  const doc = document.documentElement;
  if (doc.scrollWidth > window.innerWidth + TOLERANCE) {
    violations.push(
      `document is ${doc.scrollWidth}px wide in a ${window.innerWidth}px viewport`,
    );
  }
  const describe = (element: Element): string =>
    `${element.tagName.toLowerCase()}[${
      element.getAttribute("role") ?? ""
    }]${element.getAttribute("aria-label") ? ` "${element.getAttribute("aria-label")}"` : ""}`;
  const scrollsHorizontally = (element: Element): boolean => {
    const overflowX = getComputedStyle(element).overflowX;
    return overflowX === "auto" || overflowX === "scroll";
  };
  const container = (element: Element): Element | null => {
    for (
      let parent = element.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      const style = getComputedStyle(parent);
      const bordered = Number.parseFloat(style.borderLeftWidth) > 0;
      if (bordered || parent.getAttribute("role") === "dialog") return parent;
    }
    return null;
  };
  const groups = document.querySelectorAll(
    "[role=group], [role=tablist], [role=radiogroup]",
  );
  for (const group of groups) {
    const rect = group.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (rect.right > window.innerWidth + TOLERANCE) {
      violations.push(`${describe(group)} ends at ${Math.round(rect.right)}px, past the screen edge`);
    }
    const box = container(group)?.getBoundingClientRect();
    if (box && rect.right > box.right + TOLERANCE) {
      violations.push(
        `${describe(group)} ends at ${Math.round(rect.right)}px, past its container (${Math.round(box.right)}px)`,
      );
    }
    if (
      !scrollsHorizontally(group) &&
      group.scrollWidth > group.clientWidth + TOLERANCE
    ) {
      violations.push(
        `${describe(group)} clips its content (${group.scrollWidth}px of content in ${group.clientWidth}px)`,
      );
    }
  }
  return violations;
}
/* eslint-enable unicorn/consistent-function-scoping */

// The profile's "Connect an AI agent" card only renders while the MCP server
// is on (off by default). Turn it on for the run and put the setting back.
// The satellite dialog's deploy command legitimately contains the satellite's
// client id (a copy-paste `docker run` line), which the raw-id scan would flag.
test.use({ idLeakGuard: false });
// Serial, so one worker owns the setting for the whole file.
test.describe.configure({ mode: "serial" });
let mcpWasEnabled = false;
let seeded: Seeded | undefined;
test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  seeded = await seedSignals({ request });
  const current = await orpc<{ enabled: boolean }>({
    request,
    procedure: "auth/getMcpOAuthSettings",
    input: {},
  });
  mcpWasEnabled = current.enabled;
  if (!mcpWasEnabled) {
    await orpc({
      request,
      procedure: "auth/setMcpOAuthSettings",
      input: { enabled: true },
    });
  }
});
test.afterAll(async ({ request }) => {
  if (seeded) await removeSeeded({ request, seeded });
  if (!mcpWasEnabled) {
    await orpc({
      request,
      procedure: "auth/setMcpOAuthSettings",
      input: { enabled: false },
    });
  }
});

for (const viewport of VIEWPORTS) {
  test.describe(`options never overflow at ${viewport.name} (${viewport.width}x${viewport.height})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const guarded of PAGES) {
      test(guarded.name, async ({ page }) => {
        await page.goto(guarded.path, { timeout: NAV_TIMEOUT });
        await guarded.ready(page);
        await guarded.prepare?.(page);
        if (guarded.expectGroup) {
          // A segmented control (segments) or its dropdown fallback.
          await expect(
            page
              .getByRole("radiogroup", { name: guarded.expectGroup, exact: true })
              .or(page.getByRole("group", { name: guarded.expectGroup, exact: true }))
              .or(page.getByRole("combobox", { name: guarded.expectGroup, exact: true })),
          ).toBeVisible({ timeout: NAV_TIMEOUT });
        }
        await expect
          .poll(() => page.evaluate(findOverflowViolations), {
            timeout: 10_000,
            message: `${guarded.name} overflows horizontally`,
          })
          .toEqual([]);
      });
    }
  });
}
