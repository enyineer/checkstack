import type { Page } from "@playwright/test";
import type { Inventory } from "./qa-report.ts";
import type { QaEntry, QaRunner, Variant } from "./qa-shoot.ts";

/**
 * The states a plain "open the page" shot never shows: loading skeletons,
 * failed queries, filtered-to-nothing lists, validation errors after an empty
 * submit, the unsaved-changes prompt, multi-step result dialogs (created and
 * rotated credentials, test results), the boot screen, an unreachable backend,
 * kiosk mode, and the logged-out error paths. Reused before every release:
 * add new states HERE.
 */

export interface StateIds {
  system?: string;
  systemIds?: readonly string[];
  check?: string;
  statusSlug?: string;
  dashboard?: string;
  incidentActive?: string;
}

const ALL: readonly Variant[] = ["desktop", "phone", "dark"];

const open = (re: RegExp) => async (p: Page) => {
  await p.locator("main").getByRole("button", { name: re }).first().click({ timeout: 8000 });
  await p.waitForTimeout(900);
};

const NEW = /^(New|Add|Create|Generate|Invite)/i;

async function fillDialog({ p, values }: { p: Page; values: readonly string[] }): Promise<void> {
  const dialog = p.getByRole("dialog").first();
  const boxes = dialog.locator("input:not([type=checkbox]):not([type=radio]):not([type=hidden]):visible, textarea:visible");
  const n = await boxes.count();
  for (let i = 0; i < Math.min(n, values.length); i++) await boxes.nth(i).fill(values[i]!);
}

const submitDialog = (re: RegExp) => async (p: Page) => {
  await p.getByRole("dialog").first().getByRole("button", { name: re }).last().click({ timeout: 6000 });
  await p.waitForTimeout(1800);
};

const uniq = (): string => `qa-${Date.now().toString(36)}`;

/** A create dialog filled in and submitted: shoots the result step. */
function created({ trigger, values, submit }: { route?: string; trigger: RegExp; values: (id: string) => string[]; submit: RegExp }) {
  return async (p: Page) => {
    await open(trigger)(p);
    await fillDialog({ p, values: values(uniq()) });
    await submitDialog(submit)(p);
  };
}

/** A type-chooser tile: a radio, option or button of <main>, or its plain text. */
const tile = (p: Page, name: string) =>
  p
    .locator("main")
    .getByRole("radio", { name: new RegExp(`^${name}`) })
    .or(p.locator("main").getByRole("option", { name: new RegExp(`^${name}`) }))
    .or(p.locator("main").getByRole("button", { name: new RegExp(`^${name}`) }))
    .or(p.locator("main").getByText(name, { exact: true }))
    .first();

const SEARCH = 'main [role=searchbox], main input[type=search], main input[placeholder*="earch" i], main input[aria-label*="earch" i]';

export function stateEntries({ ids, inventory }: { ids: StateIds; inventory: Inventory }): QaEntry[] {
  const out: QaEntry[] = [];
  const add = (e: Omit<QaEntry, "area"> & { area?: string }) => out.push({ area: "", ...e });

  // ---- loading skeletons and failed queries ---------------------------------------
  const pages: [string, string, string[]][] = [
    ["home", "/", ["triage", "healthcheck", "problems", "incident", "maintenance", "dashboards"]],
    ["systems", "/systems", ["catalog", "healthcheck"]],
    ["system-hub", `/systems/${ids.system}`, ["catalog", "healthcheck", "slo", "incident"]],
    ["health-checks", "/health-checks", ["healthcheck"]],
    ["incidents", "/incidents", ["incident"]],
    ["incident-detail", `/incidents/${ids.incidentActive}`, ["incident"]],
    ["maintenance", "/maintenance", ["maintenance"]],
    ["problems", "/problems", ["problems"]],
    ["slos", "/slos", ["slo"]],
    ["anomalies", "/anomalies", ["anomaly"]],
    ["signals", "/signals", ["telemetry", "logstream", "metricstream", "tracestream"]],
    ["dashboards", "/dashboards", ["dashboards"]],
    ["status-pages", "/status-pages", ["statuspage"]],
    ["automations", "/automations", ["automation"]],
    ["oncall", "/oncall", ["oncall"]],
    ["assistant", "/assistant", ["ai"]],
    ["notifications", "/notifications", ["notification"]],
    ["secrets", "/settings/secrets", ["secrets"]],
    ["access-teams", "/settings/access/teams", ["auth"]],
    ["integrations", "/settings/integrations", ["integration"]],
    ["satellites", "/settings/satellites", ["satellite"]],
    ["voice", "/settings/voice/flows", ["voice"]],
    ["plugins", "/settings/plugins", ["pluginmanager"]],
    ["gitops", "/settings/gitops", ["gitops"]],
  ];
  for (const [name, route, plugins] of pages) {
    if (route.includes("undefined")) continue;
    add({ name: `state-loading-${name}`, route, state: `Loading skeleton: ${route} (data requests of ${plugins.join(", ")} never answer)`, intercept: { plugins, mode: "hang" }, variants: ["desktop", "phone", "dark"], kind: "state" });
    add({ name: `state-error-${name}`, route, state: `Failed query: ${route} (${plugins.join(", ")} answer HTTP 500)`, intercept: { plugins, mode: "error" }, variants: ["desktop", "phone", "dark"], kind: "state" });
  }
  add({ name: "state-boot-screen", route: "/", state: "Boot screen: every API request hangs", intercept: { plugins: ["*"], mode: "hang" }, who: "anon", variants: ["desktop", "phone", "dark"], kind: "state" });
  add({ name: "state-backend-unreachable", route: "/", state: "Backend unreachable: every API request is refused", intercept: { plugins: ["*"], mode: "abort" }, who: "anon", variants: ["desktop", "phone", "dark"], kind: "state" });
  add({ name: "state-backend-unreachable-app", route: "/systems", state: "Backend unreachable while signed in", intercept: { plugins: ["*"], mode: "abort" }, variants: ["desktop", "phone"], kind: "state" });

  // ---- filtered to nothing ----------------------------------------------------------
  // Only lists with a free-text search box. Problems, automations, users, teams, secrets, integrations,
  // log signals, anomalies, notifications and both run lists filter with chips/selects only and have no
  // text search to empty out (reported as a gap in the QA summary).
  for (const [name, route] of [
    ["systems", "/systems"], ["health-checks", "/health-checks"], ["incidents", "/incidents"],
    ["maintenance", "/maintenance"], ["slos", "/slos"], ["status-pages", "/status-pages"],
    ["dashboards", "/dashboards"], ["oncall-schedules", "/oncall"], ["oncall-pages", "/oncall/pages"],
  ] as const) {
    add({ name: `state-filtered-${name}`, route, state: `Search matches nothing: ${route}`, variants: ["desktop", "phone"], kind: "state", pre: async (p) => { await p.locator(SEARCH).first().fill("zzz-no-match-qq", { timeout: 6000 }); await p.waitForTimeout(1000); } });
  }

  // ---- long names, long lists, many chips ---------------------------------------------
  add({ name: "state-long-systems-list", route: "/systems", state: "Systems list with 40+ rows and one very long name", variants: ["desktop", "phone", "w320"], kind: "state", pre: async (p) => { await p.getByText("Customer-facing global edge", { exact: false }).first().scrollIntoViewIfNeeded().catch(() => {}); } });
  add({ name: "state-long-systems-grouped", route: "/systems", state: "Grouped systems: one system in 14 groups", variants: ["desktop", "phone"], kind: "state", pre: async (p) => { await p.getByRole("radio", { name: /^Grouped$/ }).or(p.getByRole("button", { name: /^Grouped$/ })).first().click({ timeout: 6000 }); await p.waitForTimeout(800); } });
  add({ name: "state-long-name-search", route: "/systems", state: "Systems filtered to the very long name (many group and environment chips)", variants: ["desktop", "phone", "w320", "w768"], kind: "state", pre: async (p) => { await p.locator(SEARCH).first().fill("Customer-facing global edge", { timeout: 6000 }); await p.waitForTimeout(900); } });
  add({ name: "state-long-incidents", route: "/incidents", state: "Incident with a very long title and description", variants: ["desktop", "phone", "w320"], kind: "state" });
  add({ name: "state-long-groups", route: "/systems/groups", state: "Groups with a very long name and many members", variants: ["desktop", "phone", "w320"], kind: "state" });
  add({ name: "state-long-environments", route: "/systems/environments", state: "Eight environments", variants: ["desktop", "phone"], kind: "state" });

  // ---- validation after an empty submit, and the unsaved-changes prompt ----------------------
  const newPages = inventory.routes.filter((r) => /\/(new|new\/blank)$/.test(r.path) && !r.path.includes(":") && r.chrome === "app" && !/^\/(health-checks|settings\/telemetry\/source)\/new$/.test(r.path)).map((r) => r.path);
  for (const route of newPages) {
    const slug = route.replaceAll(/[^a-z0-9]+/gi, "-").replaceAll(/^-|-$/g, "");
    add({ name: `state-empty-submit-${slug}`, route, state: `${route}: primary action pressed on the empty form (validation)`, variants: ["desktop", "phone"], kind: "state", pre: async (p) => { await p.locator("main").getByRole("button", { name: /^(create|save|add|report|schedule|publish|register|install|review)/i }).last().click({ timeout: 6000 }); await p.waitForTimeout(1000); } });
    add({ name: `state-unsaved-${slug}`, route, state: `${route}: leaving after typing (unsaved-changes prompt)`, variants: ["desktop"], kind: "state", pre: async (p) => {
      // A GitOps provider has no text field before its type is chosen; the text in a search box is no change.
      if (route.includes("/gitops/")) { await p.locator("main").getByRole("radio").first().click({ timeout: 6000 }); await p.waitForTimeout(600); }
      const text = p.locator("main input[type=text]:not([role=combobox]), main input:not([type]):not([role=combobox]), main textarea").first();
      await (route === "/slos/new" ? p.locator("#slo-target").fill("98", { timeout: 6000 }) : text.fill("Unsaved draft text", { timeout: 6000 }));
      await p.waitForTimeout(400);
      await p.locator("a:has-text('Back to app'), a[href='/']").first().click({ timeout: 6000 });
      await p.waitForTimeout(900);
    } });
  }

  // ---- multi-step editors: the health-check wizard opens with a type chooser ------------------------
  for (const name of ["Website or API", "Port", "Browser flow", "PostgreSQL database", "Certificate", "TypeScript script", "Shell script", "More types"]) {
    const slug = name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-");
    add({ name: `wizard-health-check-new-${slug}`, route: "/health-checks/new", state: `New health check, step 2 after choosing "${name}"`, variants: ["desktop", "phone"], kind: "state", pre: async (p) => { await tile(p, name).click({ timeout: 8000 }); await p.waitForTimeout(1200); } });
  }
  add({ name: "wizard-health-check-new-website-empty-submit", route: "/health-checks/new", state: "New health check (Website or API) saved with the required fields empty", variants: ["desktop", "phone"], kind: "state", pre: async (p) => {
    await tile(p, "Website or API").click({ timeout: 8000 });
    await p.waitForTimeout(1000);
    await p.locator("main").getByRole("button", { name: /^(create|save|add)/i }).last().click({ timeout: 6000 });
    await p.waitForTimeout(1000);
  } });

  add({ name: "wizard-telemetry-source-new-logs", route: "/settings/telemetry/source/new", state: "New telemetry source after choosing a type (form)", variants: ["desktop", "phone"], kind: "state", pre: async (p) => { await tile(p, "Send logs").click({ timeout: 8000 }); await p.waitForTimeout(1000); } });
  add({ name: "wizard-telemetry-source-new-empty-submit", route: "/settings/telemetry/source/new", state: "New telemetry source: Create pressed with the name empty", variants: ["desktop", "phone"], kind: "state", pre: async (p) => {
    await tile(p, "Send logs").click({ timeout: 8000 });
    await p.waitForTimeout(800);
    await p.locator("main").getByRole("button", { name: /^Create source/ }).first().click({ timeout: 6000 });
    await p.waitForTimeout(1000);
  } });

  // System tabs that stay hidden until the system has content: try systems until the tab opens.
  for (const tab of ["anomalies", "automations"]) {
    add({ name: `state-system-tab-${tab}-with-content`, route: `/systems/${ids.system}/${tab}`, state: `System hub tab ${tab} on a system that has content (first system whose tab opens)`, variants: ["desktop", "phone"], kind: "state", pre: async (p) => {
      for (const sid of ids.systemIds ?? []) {
        await p.goto(`/systems/${sid}/${tab}`, { waitUntil: "domcontentloaded" });
        await p.waitForLoadState("networkidle").catch(() => {});
        await p.waitForTimeout(1200);
        if (p.url().endsWith(`/${tab}`)) return;
      }
    } });
  }

  add({ name: "settings-root", route: "/settings", state: "Settings root (index of the settings pages)", kind: "route" });

  // ---- result states (created / rotated credentials, test results) --------------------------
  add({ name: "result-satellite-created", route: "/settings/satellites", state: "Satellite created: token shown once with the warning box", kind: "result", variants: ["desktop", "phone", "dark"], pre: created({ route: "/settings/satellites", trigger: NEW, values: (id) => [`${id}-sat`, "eu-west-1"], submit: /^(Create|Add|Save)/i }) });
  add({ name: "result-satellite-rotated", route: "/settings/satellites", state: "Satellite token replaced: new token shown once", kind: "result", variants: ["desktop"], pre: async (p) => {
    await p.locator("main").getByRole("button", { name: /^More actions/ }).first().click({ timeout: 8000 });
    await p.getByRole("menuitem", { name: /^Replace token/ }).first().click({ timeout: 6000 });
    await p.waitForTimeout(700);
    await p.getByRole("dialog").getByRole("button", { name: /^Replace token/ }).last().click({ timeout: 6000 });
    await p.waitForTimeout(1800);
  } });
  add({ name: "result-api-token-created", route: "/settings/api-tokens", state: "API token created: secret shown once", kind: "result", variants: ["desktop", "phone", "dark"], pre: created({ route: "/settings/api-tokens", trigger: NEW, values: (id) => [id], submit: /^(Create|Generate|Save)/i }) });
  add({ name: "result-application-created", route: "/settings/access/applications", state: "Application created: key shown once", kind: "result", variants: ["desktop", "phone"], pre: created({ route: "/settings/access/applications", trigger: NEW, values: (id) => [id], submit: /^(Create|Add|Save)/i }) });
  add({ name: "result-secret-created", route: "/settings/secrets", state: "Secret created", kind: "result", variants: ["desktop", "phone"], pre: created({ route: "/settings/secrets", trigger: NEW, values: (id) => [id.toUpperCase().replaceAll("-", "_"), "qa-secret-value"], submit: /^(Create|Add|Save)/i }) });
  add({ name: "result-log-stream-created", route: "/settings/telemetry/log-streams", state: "Log stream created: ingest token shown once", kind: "result", variants: ["desktop", "phone"], pre: created({ route: "/settings/telemetry/log-streams", trigger: NEW, values: (id) => [id], submit: /^(Create|Add|Save)/i }) });
  add({ name: "result-wall-link-created", route: "/settings/wall-links", state: "Wall link created: URL shown once", kind: "result", variants: ["desktop", "phone"], pre: async (p) => {
    await open(NEW)(p);
    await fillDialog({ p, values: [uniq()] });
    await p.getByRole("dialog").getByRole("radio", { name: /My team/ }).first().click({ timeout: 3000 }).catch(() => {});
    await p.waitForTimeout(400);
    await submitDialog(/^(Create|Add|Save|Generate)/i)(p);
  } });
  add({ name: "result-user-created", route: "/settings/access/users", state: "User created", kind: "result", variants: ["desktop"], pre: created({ route: "/settings/access/users", trigger: NEW, values: (id) => [`QA ${id}`, `${id}@acme.dev`, "Checkstack-Demo-2026"], submit: /^(Create|Add|Save|Invite)/i }) });
  add({ name: "result-dashboard-created", route: "/dashboards", state: "Dashboard create dialog filled", kind: "result", variants: ["desktop"], pre: async (p) => { await open(NEW)(p); await fillDialog({ p, values: [uniq()] }); } });
  add({ name: "result-secrets-backend-test", route: "/settings/secrets/backend/setup", state: "Secrets storage backend: another store chosen, with its settings and the test", kind: "result", variants: ["desktop", "phone"], pre: async (p) => { await p.locator("main").getByRole("radio", { name: /^HashiCorp Vault/ }).click({ timeout: 6000 }); await p.waitForTimeout(600); await p.locator("main").getByRole("textbox", { name: /Vault address/i }).fill("https://vault.acme.invalid", { timeout: 6000 }); await p.locator("main").getByRole("button", { name: /^Run test$/ }).scrollIntoViewIfNeeded({ timeout: 6000 }); await p.waitForTimeout(600); } });
  add({ name: "result-integration-test", route: "/settings/integrations/provider/integration-jira.jira", state: "Integration connection: test result (failure, unreachable host)", kind: "result", variants: ["desktop", "phone"], pre: async (p) => {
    await p.locator("main").getByRole("button", { name: /^More actions/ }).first().click({ timeout: 6000 });
    await p.getByRole("menuitem", { name: /^Test/ }).first().click({ timeout: 6000 });
    await p.waitForTimeout(3500);
  } });
  if (ids.check) {
    add({ name: "result-health-check-test", route: `/health-checks/${ids.check}`, state: "Health check editor: Test now result", kind: "result", variants: ["desktop"], pre: async (p) => { for (const name of [/^Test$/, /^Test now$/]) { await p.getByRole("button", { name }).first().click({ timeout: 10_000 }); await p.waitForTimeout(800); } await p.waitForTimeout(5000); } });
  }
  add({ name: "result-notification-test", route: "/settings/notifications/channels", state: "Notification channel: test message", kind: "result", variants: ["desktop"], pre: async (p) => { await p.locator("main").getByRole("button", { name: /send test|test/i }).first().click({ timeout: 6000 }); await p.waitForTimeout(2000); } });

  // ---- logged-out error paths --------------------------------------------------------------
  add({ name: "auth-login-wrong-password", route: "/auth/login", state: "Sign-in with a wrong password", who: "anon", variants: ["desktop", "phone", "dark"], kind: "public", pre: async (p) => { await p.locator("#email").fill("alex@acme.dev"); await p.locator("#password").fill("Wrong-Password-1"); await p.locator("button[type=submit]").first().click(); await p.waitForTimeout(1800); } });
  add({ name: "auth-login-empty-submit", route: "/auth/login", state: "Sign-in submitted empty", who: "anon", variants: ["desktop", "phone"], kind: "public", pre: async (p) => { await p.locator("button[type=submit]").first().click(); await p.waitForTimeout(900); } });
  add({ name: "auth-register-empty-submit", route: "/auth/register", state: "Sign-up submitted empty", who: "anon", variants: ["desktop", "phone"], kind: "public", pre: async (p) => { await p.locator("button[type=submit]").first().click(); await p.waitForTimeout(900); } });
  add({ name: "auth-forgot-password-sent", route: "/auth/forgot-password", state: "Forgot password: request sent", who: "anon", variants: ["desktop", "phone"], kind: "public", pre: async (p) => { await p.locator("input[type=email], #email").first().fill("alex@acme.dev"); await p.locator("button[type=submit]").first().click(); await p.waitForTimeout(1800); } });
  add({ name: "auth-link-request-not-me", route: "/auth/link-requests/00000000-0000-0000-0000-000000000000/not-me", state: "Account link request: not me (unknown request)", who: "anon", variants: ["desktop", "phone"], kind: "public" });
  add({ name: "auth-oauth-consent-with-params", route: "/auth/oauth-consent?client_id=qa-client&scope=openid%20profile", state: "OAuth consent with a client and scopes", variants: ["desktop", "phone"], kind: "public" });

  // ---- public surfaces ------------------------------------------------------------------------
  if (ids.statusSlug) {
    const base = `/statuspage/view/${ids.statusSlug}`;
    add({ name: "public-status-not-found", route: "/statuspage/view/does-not-exist-qa", state: "Public status page that does not exist", who: "anon", variants: ["desktop", "phone"], kind: "public" });
    add({ name: "public-status-error", route: base, state: "Public status page: data request fails", who: "anon", intercept: { plugins: ["statuspage"], mode: "error" }, variants: ["desktop", "phone"], kind: "public" });
    add({ name: "public-status-loading", route: base, state: "Public status page: loading skeleton", who: "anon", intercept: { plugins: ["statuspage"], mode: "hang" }, variants: ["desktop", "phone"], kind: "public" });
  }
  add({ name: "public-dashboard-not-found", route: "/dashboards/public/00000000-0000-0000-0000-000000000000", state: "Public dashboard that does not exist", who: "anon", variants: ["desktop", "phone"], kind: "public" });
  add({ name: "kiosk-home", route: "/?kiosk", state: "Kiosk (wall) mode: home", variants: ["desktop", "phone", "dark"], kind: "public" });
  if (ids.dashboard) add({ name: "kiosk-dashboard", route: `/dashboards/${ids.dashboard}?kiosk`, state: "Kiosk (wall) mode: dashboard", variants: ["desktop", "dark"], kind: "public" });
  add({ name: "kiosk-systems", route: "/systems?kiosk", state: "Kiosk mode on a route that supports it", variants: ["desktop"], kind: "public" });
  add({ name: "kiosk-problems", route: "/problems?kiosk", state: "Kiosk mode: problems", variants: ["desktop"], kind: "public" });

  void ALL;
  return out;
}

/**
 * The guided tour, chapter by chapter: opens the tour panel from the welcome card, then
 * for every chapter shoots the chapter view, the same page with a part folded away
 * (`-step-open`: the panel on a phone, a navigation group on a desktop; the name is
 * kept from an earlier set), and what "Show me where" of the first step points at
 * (`-spotlight`). Names start with `tour-chapter-`.
 */
export async function captureTour({ runner, area, variant, reset }: { runner: Pick<QaRunner, "page" | "capture">; area: string; variant: "desktop" | "phone"; reset: () => Promise<void> }): Promise<number> {
  const page = await runner.page({ who: "admin", variant });
  const open = async (): Promise<void> => {
    await reset();
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(1200);
    // The card on Home is folded while something needs attention; the account menu always has the tour.
    await page.getByRole("button", { name: /Alex Rivera/ }).first().click({ timeout: 10_000 });
    await page.getByRole("menuitem", { name: /Take the tour/ }).click({ timeout: 10_000 });
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: /^All chapters/ }).first().click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);
  };
  await open();
  const labels = await page.locator("button[data-chapter-id]").evaluateAll((els) => els.map((e) => (e.textContent ?? "").replaceAll(/\s+/g, " ").trim()).filter((t) => t.length > 0));
  const shoot = async ({ name, state }: { name: string; state: string }): Promise<void> => {
    await runner.capture({ entry: { area, name, route: "/", state, kind: "state", fast: true }, variant, action: async () => {} });
  };
  await shoot({ name: "tour-chapters", state: "Tour: all chapters" });
  let taken = 1;
  for (const [index, label] of labels.entries()) {
    const slug = label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").slice(0, 28).replaceAll(/^-|-$/g, "");
    const stem = `tour-chapter-${String(index + 1).padStart(2, "0")}-${slug}`;
    try {
      if (index > 0) await open();
      await page.locator("button[data-chapter-id]").nth(index).click({ timeout: 6000 });
      await page.waitForTimeout(900);
      await shoot({ name: stem, state: `Tour chapter "${label}"` });
      taken++;
      const step = page.locator("main ~ * button[aria-expanded], [role=complementary] button[aria-expanded], aside button[aria-expanded]").first();
      if (await step.isVisible().catch(() => false)) {
        await step.click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(600);
        await shoot({ name: `${stem}-step-open`, state: variant === "phone" ? `Tour chapter "${label}", panel folded to its current step` : `Tour chapter "${label}", next to a folded navigation group` });
        taken++;
      }
      const show = page.getByRole("button", { name: /^(Show me where|Show me|Show)$/ }).first();
      // The shot before folded the panel away on a phone: open it again first.
      if (!(await show.isVisible().catch(() => false))) {
        await step.click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(600);
      }
      if (await show.isVisible().catch(() => false)) {
        await show.click({ timeout: 3000 }).catch(() => {});
        // The tour looks for the target for 2 s before it says that it is on another page.
        await page.waitForTimeout(2700);
        await shoot({ name: `${stem}-spotlight`, state: `Tour chapter "${label}", spotlight on the first step's target` });
        taken++;
      }
    } catch (error) {
      console.warn(`  tour chapter ${label} failed: ${String(error).slice(0, 120)}`);
    }
  }
  return taken;
}
