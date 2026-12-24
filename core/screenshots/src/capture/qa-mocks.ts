import type { Page, Route } from "@playwright/test";
import { BASE_URL, PUBLIC_ORIGIN } from "../config.ts";

/**
 * Stubbed answers for the shots whose real answer needs something the QA
 * instance does not have: the npm registry, a browser runtime for browser
 * checks, an AI provider, a chat service. Only the answer is stubbed; the page
 * that shows it is the real one.
 */

type Json = Record<string, unknown>;

/** Answer one procedure (`plugin/procedure`) with `reply(input, real)`; `real` fetches the backend's own answer. */
export async function stub({
  page,
  procedure,
  reply,
}: {
  page: Page;
  procedure: string;
  reply: (args: { input: Json; real: () => Promise<unknown> }) => unknown;
}): Promise<void> {
  const [plugin, name] = procedure.split("/");
  await page.route(`**/api/${plugin}/v1/${name}`, async (route: Route) => {
    const posted = route.request().postDataJSON() as { json?: Json } | null;
    const real = async (): Promise<unknown> => {
      const response = await route.fetch({ url: route.request().url().replace(PUBLIC_ORIGIN, BASE_URL) });
      return ((await response.json()) as { json: unknown }).json;
    };
    await route.fulfill({ json: { json: await reply({ input: posted?.json ?? {}, real }) } });
  });
}

/** The npm registry answers of the script packages page. */
export async function stubPackageRegistry(page: Page): Promise<void> {
  await stub({
    page,
    procedure: "script-packages/searchPackages",
    reply: () => ({
      items: [
        { name: "lodash", version: "4.17.21", description: "Lodash modular utilities." },
        { name: "lodash-es", version: "4.17.21", description: "Lodash exported as ES modules." },
        { name: "lodash.merge", version: "4.6.2", description: "The Lodash method _.merge exported as a module." },
        { name: "@types/lodash", version: "4.17.13", description: "TypeScript definitions for lodash" },
        { name: "lodash.debounce", version: "4.0.8", description: "The lodash method _.debounce exported as a module." },
      ],
    }),
  });
  await stub({
    page,
    procedure: "script-packages/getPackageVersions",
    reply: () => ({ versions: ["4.17.21", "4.17.20", "4.17.19", "4.17.15", "4.16.6", "3.10.1"], distTags: { latest: "4.17.21" } }),
  });
}

/** What the registry says about a plugin before it is installed. */
export async function stubInstallPreview(page: Page): Promise<void> {
  const base = {
    version: "1.2.0",
    description: "Checks the depth and the consumers of RabbitMQ queues.",
    author: { name: "Acme Platform Team", email: "platform@acme.dev" },
    license: "MIT",
    homepage: "https://github.com/acme/checkstack-rabbitmq",
  };
  const primary = { ...base, name: "@acme/healthcheck-rabbitmq-backend", checkstack: { type: "backend", pluginId: "healthcheck-rabbitmq" } };
  await stub({
    page,
    procedure: "pluginmanager/previewInstall",
    reply: () => ({
      titles: {
        "@acme/healthcheck-rabbitmq-backend": "RabbitMQ",
        "@acme/healthcheck-rabbitmq-frontend": "RabbitMQ",
      },
      change: "install",
      primary,
      packages: [primary, { ...base, name: "@acme/healthcheck-rabbitmq-frontend", checkstack: { type: "frontend", pluginId: "healthcheck-rabbitmq" } }],
      compatibilityIssues: [],
      totalSizeBytes: 148_212,
      hasInstallScripts: true,
    }),
  });
}

/** A chat button's link waiting for this person: with a code (personal) or bound to the clicker (team channel). */
export async function stubChatLink(page: Page): Promise<void> {
  await stub({
    page,
    procedure: "notification/getChatLinkRequest",
    reply: ({ input }) => ({
      status: "pending",
      id: input.id,
      strategyId: "notification-slack.slack",
      channelName: "Slack",
      externalUserId: "U04ALEXR",
      displayName: "Alex Rivera (Slack)",
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      attemptsLeft: 5,
    }),
  });
}

/** The state right after install: a platform admin still has to choose what to share. */
export async function stubUsageDecision(page: Page): Promise<void> {
  await stub({
    page,
    procedure: "usage-reporting/getStatus",
    reply: async ({ real }) => ({ ...((await real()) as Json), needsDecision: true, source: "default" }),
  });
}

// ---- things a demo server does not have -----------------------------------------------

const archivedChat = (id: string, title: string) => ({ id, title, integrationId: null, model: null, permissionMode: "approve", createdAt: "2026-03-02T09:00:00.000Z", updatedAt: "2026-03-02T09:12:00.000Z" });

/** Two chats that a version before 1.0 archived when they were deleted. */
export async function stubArchivedChats(page: Page): Promise<void> {
  await stub({
    page,
    procedure: "ai/listConversations",
    reply: ({ input, real }) => (input?.archived === true ? { conversations: [archivedChat("archived-1", "Why did checkout fail in March?"), archivedChat("archived-2", "Draft an update for the database upgrade")] } : real()),
  });
}

/** A plugin somebody installed, and what its uninstall takes with it. */
export async function stubInstalledPlugin(page: Page): Promise<void> {
  const name = "@acme/healthcheck-rabbitmq-backend";
  const plugin = { instances: [], name, version: "1.2.0", type: "backend", enabled: true, isUninstallable: true, isPrimary: true, bundleId: null, source: { type: "npm", packageName: name, version: "1.2.0" }, metadata: { description: "Checks the depth and the consumers of RabbitMQ queues.", checkstack: { type: "backend", pluginId: "healthcheck-rabbitmq", displayName: "RabbitMQ" } } };
  await stub({ page, procedure: "pluginmanager/list", reply: async ({ real }) => { const all = (await real()) as Json; return { ...all, plugins: [...(all.plugins as unknown[]), plugin] }; } });
  await stub({ page, procedure: "pluginmanager/previewUninstall", reply: () => ({ pluginName: name, titles: { [name]: "RabbitMQ" }, siblings: [], dependents: [], schemasToDrop: ["plugin_healthcheck-rabbitmq"], schemasKept: [], pluginConfigCount: 1 }) });
}

/** One package that scripts may use. */
export async function stubAllowedPackage(page: Page): Promise<void> {
  await stub({ page, procedure: "script-packages/listPackages", reply: () => ({ items: [{ name: "lodash", version: "4.17.21", enabled: true, addedBy: null }] }) });
}

/** A registry of a company, with a stored access token. */
export async function stubPrivateRegistry(page: Page): Promise<void> {
  await stub({ page, procedure: "script-packages/getRegistryConfig", reply: async ({ real }) => ({ ...((await real()) as Json), registryUrl: "https://npm.acme.dev/", hasAuthToken: true }) });
}

/** A status page with a verified domain of its own. */
export async function stubCustomDomain(page: Page): Promise<void> {
  await stub({
    page,
    procedure: "statuspage/getStatusPage",
    reply: async ({ real }) => ({ ...((await real()) as Json), customDomain: { domain: "status.acme.dev", verification: { recordName: "_checkstack.status.acme.dev", recordValue: "checkstack-verify=made-up" }, verified: true, verifiedAt: "2026-06-01T08:00:00.000Z" } }),
  });
}

/** Files that are stored on S3 already. */
export async function stubFilledStorage(page: Page): Promise<void> {
  const id = "storage-s3.s3";
  await stub({
    page,
    procedure: "storage/getOverview",
    reply: async ({ real }) => {
      const overview = (await real()) as Json;
      const adapters = (overview.adapters as Json[]).map((adapter) => (adapter.id === id ? { ...adapter, configured: true, config: { bucket: "acme-checkstack", region: "eu-central-1" } } : adapter));
      const namespaces = (overview.namespaces as Json[]).map((namespace, index) => (index === 0 ? { ...namespace, byAdapter: [{ adapterId: id, objects: 214, bytes: 88_000_000 }] } : namespace));
      return { ...overview, adapters, namespaces };
    },
  });
}

/** The first source does not get its data. */
export async function stubFailingSource(page: Page): Promise<void> {
  await stub({
    page,
    procedure: "telemetry/listSources",
    reply: async ({ real }) => {
      const { sources } = (await real()) as { sources: Json[] };
      return { sources: sources.map((source, index) => (index === 0 ? { ...source, consecutiveFailures: 4, lastError: "The server at https://metrics.acme.dev did not answer within 10 seconds." } : source)) };
    },
  });
}

// ---- browser checks -------------------------------------------------------------

const SHOP_PAGE = btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" font-family="Helvetica, Arial, sans-serif">
<rect width="1280" height="720" fill="#fafaf9"/><rect width="1280" height="64" fill="#1f3a5f"/><text x="40" y="41" font-size="24" fill="#fff">Acme Shop</text>
<rect x="760" y="16" width="320" height="32" rx="4" fill="#fff"/><text x="772" y="38" font-size="15" fill="#78716c">Search products</text><text x="1140" y="40" font-size="16" fill="#fff">Cart (0)</text>
<rect x="80" y="110" width="460" height="460" rx="8" fill="#dbeafe"/><circle cx="310" cy="340" r="110" fill="#60a5fa"/><text x="600" y="150" font-size="32" font-weight="bold" fill="#1c1917">Coffee mug, blue</text>
<text x="600" y="190" font-size="22" fill="#44403c">EUR 14.90</text><text x="600" y="245" font-size="15" fill="#57534e">Size</text><rect x="600" y="256" width="260" height="40" rx="4" fill="#fff" stroke="#a8a29e"/><text x="614" y="282" font-size="16" fill="#1c1917">Large</text>
<rect x="600" y="322" width="20" height="20" fill="#1f3a5f"/><text x="632" y="338" font-size="16" fill="#1c1917">Gift wrap</text>
<rect x="600" y="370" width="260" height="48" rx="4" fill="#a8a29e"/><text x="686" y="400" font-size="17" fill="#fff">Sold out</text>
<rect y="640" width="1280" height="80" fill="#292524"/><text x="40" y="686" font-size="16" fill="#fff">We use cookies.</text><rect x="940" y="660" width="260" height="40" rx="4" fill="#fff"/><text x="972" y="685" font-size="15" fill="#1c1917">Only necessary cookies</text></svg>`,
);

const FLOW_ITEM = "browser-flow-1";
const STEP_IDS = ["open_shop", "accept", "search", "press_enter", "pick", "size", "terms", "add", "in_cart"] as const;
const STEP_LABELS = ["Go to https://shop.acme.dev/", "Click button 'Only necessary cookies'", "Type into 'Search products'", "Press Enter", "Click link 'Coffee mug, blue'", "Choose 'Large' in 'Size'", "Turn on 'Gift wrap'", "Click button 'Add to cart'", "Check 'cart-count'"] as const;
const STEP_MS = [1240, 180, 95, 640, 910, 74, 61, 220, 48] as const;

export type BrowserOutcome = "passed" | "failed" | "transport" | "snapshot";

function picture({ index }: { index: number }): Json {
  return { kind: "body", id: `${FLOW_ITEM}:screenshots:${index}`, label: `Screenshots · ${index + 1}. ${STEP_LABELS[index]}`, text: SHOP_PAGE, byteLength: 2100, contentType: "image/svg+xml", binary: true };
}

/** What the browser runtime returns for the seeded "Order in the shop" flow. */
export function browserEnvelope({ outcome }: { outcome: BrowserOutcome }): Json {
  const at = new Date().toISOString();
  if (outcome === "transport") {
    return { verdict: "failed", summary: "The browser could not open https://shop.acme.dev/: the name could not be resolved.", durationMs: 1820, at, sections: [], itemErrors: [{ itemId: FLOW_ITEM, itemLabel: "Browser flow", message: "Could not open https://shop.acme.dev/: the name could not be resolved." }] };
  }
  const failedAt = outcome === "failed" ? 7 : -1;
  const ran = outcome === "snapshot" ? 1 : STEP_IDS.length;
  const trace = STEP_IDS.slice(0, ran).map((id, index) => {
    const base = { id, label: STEP_LABELS[index], type: ["goto", "click", "fill", "press", "click", "select", "setChecked", "click", "check"][index] };
    if (failedAt >= 0 && index > failedAt) return { ...base, status: "skipped", durationMs: 0 };
    if (index === failedAt) return { ...base, status: "failed", durationMs: 10_000, attempts: 1, failureClass: "locator_not_found", message: "No element matched button 'Add to cart'", matchCount: 0, box: { x: 600, y: 370, width: 260, height: 48 }, suggestions: [{ role: "button", name: "Sold out" }] };
    return { ...base, status: "passed", durationMs: STEP_MS[index] };
  });
  const sections: Json[] = [
    { kind: "value", id: FLOW_ITEM, label: "Browser flow", value: { passed: outcome !== "failed", stepsPassed: failedAt >= 0 ? failedAt : ran, durationMs: 3468 } },
    { kind: "body", id: `${FLOW_ITEM}:stepTrace`, label: "Step results", text: JSON.stringify(trace), byteLength: 1400 },
  ];
  if (outcome === "snapshot") {
    const element = ({ role, name, tag, box, matches = 1 }: { role: string; name: string; tag: string; box: [number, number, number, number]; matches?: number }): Json => ({ role, name, tag, box: { x: box[0], y: box[1], width: box[2], height: box[3] }, locator: { role, name, exact: true }, matches });
    const snapshot = {
      url: "https://shop.acme.dev/",
      title: "Coffee mug, blue - Acme Shop",
      viewport: { width: 1280, height: 720 },
      elements: [
        element({ role: "searchbox", name: "Search products", tag: "input", box: [760, 16, 320, 32] }),
        element({ role: "link", name: "Cart (0)", tag: "a", box: [1130, 16, 80, 32], matches: 2 }),
        element({ role: "combobox", name: "Size", tag: "select", box: [600, 256, 260, 40] }),
        element({ role: "checkbox", name: "Gift wrap", tag: "input", box: [600, 322, 20, 20] }),
        element({ role: "button", name: "Only necessary cookies", tag: "button", box: [940, 660, 260, 40] }),
      ],
    };
    sections.push({ kind: "body", id: `${FLOW_ITEM}:snapshot`, label: "Page elements", text: JSON.stringify(snapshot), byteLength: 900 }, picture({ index: 0 }));
    return { verdict: "passed", summary: "Stopped after step 1", at, durationMs: 1410, sections };
  }
  const shown = failedAt >= 0 ? failedAt : STEP_IDS.length - 1;
  sections.push(...Array.from({ length: shown + 1 }, (_, index) => picture({ index })));
  return {
    verdict: outcome === "failed" ? "failed" : "passed",
    summary: outcome === "failed" ? "Step 8 failed: no element matched button 'Add to cart'" : "All 9 steps passed",
    durationMs: outcome === "failed" ? 13_400 : 3468,
    at,
    location: { label: "Local" },
    sections,
  };
}

/** A server that can run browser checks: the strategy is available and Test now answers with `outcome`. */
export async function stubBrowserRuntime({ page, outcome }: { page: Page; outcome: BrowserOutcome }): Promise<void> {
  await stub({
    page,
    procedure: "healthcheck/getStrategies",
    reply: async ({ real }) => ((await real()) as Json[]).map((s) => (s.id === "healthcheck-browser.browser" ? { ...s, unavailableReason: undefined } : s)),
  });
  await stub({ page, procedure: "healthcheck/testNow", reply: () => browserEnvelope({ outcome }) });
}

// ---- assistant --------------------------------------------------------------------

/** One streamed assistant turn. `chunks` are the stream parts the chat endpoint sends. */
export async function stubAssistantTurn({ page, chunks }: { page: Page; chunks: readonly Json[] }): Promise<void> {
  await page.route("**/api/ai/chat", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: [...chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`), "data: [DONE]\n\n"].join(""),
    });
  });
}

const BEFORE_RUNBOOK = "Restart the consumer.\nCheck the queue depth.";
const AFTER_RUNBOOK = "Check the queue depth first.\nIf it grows, restart the consumer.\nTell the payments team in the war room.";

/** A tool call, its answer, a change that waits for approval, and a tool that failed. */
export function assistantToolTurn(): Json[] {
  const text = (id: string, delta: string): Json => ({ type: "text-delta", id, delta });
  return [
    { type: "start-step" },
    text("t1", "I will look at what is wrong with **orders-api** first."),
    { type: "tool-input-available", toolCallId: "c1", toolName: "system.issues", input: {} },
    { type: "tool-output-available", toolCallId: "c1", output: { systems: 1 } },
    { type: "start-step" },
    { type: "tool-input-available", toolCallId: "c2", toolName: "healthcheck.runHistory", input: {} },
    { type: "tool-output-error", toolCallId: "c2", errorText: "You may not read the run history of this check." },
    { type: "start-step" },
    text("t2", "Three requests of **Orders API** fail since 14:05. The run history is not open to me, so I used the current problem. This change makes the check wait longer before it alerts, and updates the note for the person on call:"),
    { type: "tool-input-available", toolCallId: "c3", toolName: "healthcheck.update", input: {} },
    {
      type: "tool-output-available",
      toolCallId: "c3",
      output: {
        __confirm: true,
        toolName: "healthcheck.update",
        effect: "mutate",
        summary: "Update the health check \"Orders API\"",
        token: "stub-token",
        payload: {},
        changes: [
          { label: "Runs every", before: "1 minute", after: "2 minutes" },
          { label: "Notes", before: BEFORE_RUNBOOK, after: AFTER_RUNBOOK, multiline: true },
        ],
        details: [
          { label: "Health check", value: "Orders API" },
          { label: "Runs every", value: "2 minutes" },
        ],
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    },
  ];
}

/** A Chrome Recorder export of buying a mug: a cookie banner, a password and a check. */
export const SHOP_RECORDING = JSON.stringify({
  title: "Sign in and buy a mug",
  steps: [
    { type: "setViewport", width: 1280, height: 720, deviceScaleFactor: 1, isMobile: false, hasTouch: false, isLandscape: false },
    { type: "navigate", url: "https://shop.acme.dev/login", assertedEvents: [{ type: "navigation", url: "https://shop.acme.dev/login", title: "Sign in" }] },
    { type: "click", target: "main", selectors: [["aria/Accept all cookies"], ["#cookies > button"]], offsetX: 20, offsetY: 12 },
    { type: "change", target: "main", selectors: [["aria/Email address"], ["#email"]], value: "monitor@acme.dev" },
    { type: "change", target: "main", selectors: [["aria/Password"], ["#password"]], value: "not-a-real-password" },
    { type: "click", target: "main", selectors: [["aria/Sign in"], ["button[type=submit]"]], offsetX: 30, offsetY: 14 },
    { type: "click", target: "main", selectors: [["div:nth-of-type(3) > a"]], offsetX: 40, offsetY: 20 },
    { type: "scroll", target: "main", x: 0, y: 420 },
    { type: "waitForElement", target: "main", selectors: [["aria/Add to cart"]] },
  ],
});
