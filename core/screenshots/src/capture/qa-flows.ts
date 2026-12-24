import type { Page } from "@playwright/test";
import pg from "pg";
import { queryRows } from "../seed/pg-rows.ts";
import { stubBackstagePreviews } from "./qa-backstage.ts";
import { FIXTURE_NOW, LIVE_AUTOMATIONS } from "../seed/qa-live.ts";
import type { Fixture } from "../seed/qa-fixture.ts";
import { BRAND_LOGO_URL, BRAND_PAGE_SLUG, LINK_TOKENS, PUBLIC_MAINTENANCES, resetSubscriberLinks, SERIES_DASHBOARD } from "../seed/qa-surfaces.ts";
import { AREAS, areaOf } from "./qa-areas.ts";
import { fill, press, tap } from "./qa-dialogs.ts";
import { SUBSCRIBE_PAGE_SLUG } from "./qa-extras.ts";
import { assistantToolTurn, stubAssistantTurn, stubBrowserRuntime, stubChatLink, type BrowserOutcome } from "./qa-mocks.ts";
import type { QaEntry, Variant } from "./qa-shoot.ts";

/**
 * States that need several steps, a changed service or a stubbed answer: open
 * and closed problems of every kind, an unreachable server after its retries,
 * "Test now" results, failed runs with their reason, call flow step sheets,
 * assistant turns, status page subscriptions, Backstage previews, runs of a
 * real trigger, charts by number of series and the wall.
 */

type Step = (page: Page) => Promise<void>;
type Draft = Omit<QaEntry, "area">;

const D: readonly Variant[] = ["desktop", "phone", "dark"];
const M: readonly Variant[] = ["desktop", "phone"];

const seq = (...steps: Step[]): Step => async (page) => {
  for (const step of steps) await step(page);
};
const pause = (ms: number): Step => async (page) => {
  await page.waitForTimeout(ms);
};
const slug = (value: string): string => value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "");

/** Choose an option of a select by its label. */
const choose = ({ nth, option }: { nth: number; option: RegExp }): Step => async (page) => {
  await page.locator("main button[role=combobox]").nth(nth).click({ timeout: 9000 });
  await page.getByRole("option", { name: option }).first().click({ timeout: 9000 });
  await page.waitForTimeout(700);
};

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="40"><rect width="40" height="40" rx="8" fill="#b3123f"/><path d="M10 14h20l-3 16H13z" fill="#fff"/><text x="52" y="27" font-family="Helvetica, Arial" font-size="20" font-weight="bold" fill="#b3123f">Acme Shop</text></svg>`;

/** Answer a procedure with 403, as the backend does for a record the reader may not open. */
const refuse = (procedure: string) => (p: Page) =>
  p.route(`**/api/${procedure}`, (route) => route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ defined: false, code: "FORBIDDEN", status: 403, message: "Forbidden" }) }));

async function lookups({ databaseUrl }: { databaseUrl: string }) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const rows = (sql: string, params: unknown[] = []): Promise<Record<string, string>[]> => queryRows<Record<string, string>>({ pool, sql, params });
  const first = async (sql: string, params: unknown[] = []): Promise<Record<string, string> | undefined> => {
    const [row] = await rows(sql, params);
    return row;
  };
  const lastRun = (check: string): Promise<Record<string, string> | undefined> =>
    first(`select r.id, r.system_id, r.configuration_id from plugin_healthcheck.health_check_runs r join plugin_healthcheck.health_check_configurations c on c.id = r.configuration_id where c.name = $1 and r.status = 'unhealthy' order by r.timestamp desc limit 1`, [check]);
  try {
    const liveProblem = await first(`select p.id from plugin_problems.problems p join plugin_catalog.systems s on s.id = p.system_id where s.name = 'orders-api' and p.kind_id = 'healthcheck.check-failing' and p.state <> 'closed' and not (p.key ? 'qa') order by p.opened_at limit 1`);
    const series = await first(`select id from plugin_dashboards.dashboards where title = $1`, [SERIES_DASHBOARD]);
    return {
      problems: await rows(
        `select distinct on (kind_id, case when state = 'closed' then 'closed' else 'open' end) id, kind_id, case when state = 'closed' then 'closed' else 'open' end as phase
         from plugin_problems.problems where story_latest is not null
         order by kind_id, case when state = 'closed' then 'closed' else 'open' end, (key ? 'qa') desc, opened_at desc`,
      ),
      liveProblem: liveProblem?.id,
      failedRuns: {
        http: await lastRun("Orders API"),
        "multi-step": await lastRun("Place an order (multi-step)"),
        transport: await lastRun("Orders database port"),
      },
      triggeredRuns: await rows(
        `select r.id, r.automation_id, a.name from plugin_automation.automation_runs r join plugin_automation.automations a on a.id = r.automation_id where a.name = any($1) and r.trigger_event_id = 'incident.incident_opened' order by r.started_at desc`,
        [[LIVE_AUTOMATIONS.recheck, LIVE_AUTOMATIONS.stop]],
      ),
      series: series?.id,
      maintenances: await rows(`select id, status from plugin_maintenance.maintenances where title = any($1) order by start_at`, [Object.values(PUBLIC_MAINTENANCES)]),
      flows: await rows(`select id, name from plugin_voice.call_flows`),
    };
  } finally {
    await pool.end();
  }
}

/** Open the test drawer of the check editor and run the test. */
const testNow: Step = seq(tap(/^Test$/), tap(/^Test now$/), pause(4500));

export async function flowEntries({
  ids,
  databaseUrl,
  fixture,
  walls,
}: {
  ids: Record<string, string | undefined>;
  databaseUrl: string;
  fixture: Fixture;
  walls: { dashboard?: string; home?: string };
}): Promise<QaEntry[]> {
  const found = await lookups({ databaseUrl });
  const out: QaEntry[] = [];
  const add = (entry: Draft): void => {
    if (entry.route.includes("undefined")) throw new Error(`Seeded record missing for ${entry.name}: ${entry.route}`);
    out.push({ area: AREAS[areaOf({ route: entry.route, name: entry.name })], kind: "state", variants: M, ...entry });
  };

  // ---- 1. problems of every kind ---------------------------------------------------
  for (const p of found.problems) {
    add({ name: `story-${slug(p.kind_id ?? "")}-${p.phase}`, route: `/problems/${p.id}`, state: `Problem of kind ${p.kind_id}, ${p.phase}: story written by the plugin`, variants: p.kind_id === "healthcheck.check-failing" ? D : M });
  }
  add({ name: "story-live-check-failing", route: `/problems/${found.liveProblem}`, state: "Problem opened by real failing runs: then and now", variants: D });

  // ---- 2. and 3. the server does not answer, or answers with errors ------------------
  const offline = { plugins: ["*"], mode: "abort" } as const;
  add({ name: "state-unreachable-signed-out-20s", route: "/", who: "anon", state: "Server unreachable, signed out, 20 seconds after opening", intercept: offline, waitMs: 20_000, variants: D });
  add({ name: "state-unreachable-signed-in-20s", route: "/systems", state: "Server unreachable, signed in, 20 seconds after opening", intercept: offline, waitMs: 20_000, variants: D });
  add({ name: "state-unreachable-signed-in-60s", route: "/systems", state: "Server unreachable, signed in, 60 seconds after opening", intercept: offline, waitMs: 60_000 });
  add({
    name: "state-unreachable-while-open",
    route: "/systems",
    state: "The server goes away while the systems page is open; another page is opened 20 seconds later",
    setup: async () => {},
    pre: async (page) => {
      await page.route("**/api/**", (route) => route.abort("connectionrefused"));
      await page.evaluate(() => {
        globalThis.history.pushState({}, "", "/incidents");
        globalThis.dispatchEvent(new PopStateEvent("popstate"));
      });
      await page.waitForTimeout(20_000);
    },
  });
  add({ name: "state-home-failing-final", route: "/", state: "Home: every data request fails, after all retries", intercept: { plugins: ["triage", "healthcheck", "problems", "incident", "maintenance", "dashboards", "catalog", "slo", "anomaly", "announcement"], mode: "error" }, waitMs: 30_000, variants: D });

  // ---- 5. results of "Test now" -------------------------------------------------------
  const good = Object.fromEntries(Object.keys(FIXTURE_NOW).map((path) => [path, { ...FIXTURE_NOW[path], status: path === "/api/cart" ? 201 : 200 }]));
  const service = (mode: "good" | "failing" | "closed") => async () => {
    if (mode === "closed") fixture.stop();
    if (mode === "good") fixture.set(good);
    return () => {
      fixture.start();
      fixture.set(FIXTURE_NOW);
    };
  };
  for (const [kind, route] of [["http", `/health-checks/${ids.liveHttp}`], ["multi-step", `/health-checks/${ids.liveSteps}`]] as const) {
    for (const [outcome, mode, text] of [["success", "good", "passed"], ["failed-rule", "failing", "a rule failed"], ["transport-failure", "closed", "the service refused the connection"]] as const) {
      add({ name: `test-now-${kind}-${outcome}`, route, state: `Health check editor (${kind}): Test now, ${text}`, setup: service(mode), pre: testNow, fixedWindow: true, variants: D, kind: "result" });
      if (outcome !== "success") add({ name: `test-now-${kind}-${outcome}-full`, route, state: `Health check editor (${kind}): Test now, ${text}, panel at full height`, setup: service(mode), pre: seq(testNow, expandDrawer), fixedWindow: true, kind: "result" });
    }
  }
  const browserOutcomes: readonly [string, BrowserOutcome, string][] = [["success", "passed", "passed"], ["failed-rule", "failed", "a step failed"], ["transport-failure", "transport", "the page could not be opened"]];
  for (const [outcome, answer, text] of browserOutcomes) {
    const base = { route: `/health-checks/${ids.liveBrowser}`, setup: (page: Page) => stubBrowserRuntime({ page, outcome: answer }), kind: "result" as const };
    add({ ...base, name: `test-now-browser-${outcome}`, state: `Health check editor (browser): Test now, ${text}`, pre: testNow, fixedWindow: true, variants: D });
    add({ ...base, name: `test-now-browser-${outcome}-steps`, state: `Health check editor (browser): result shown on the steps, ${text}`, pre: seq(testNow, closeDrawer, scrollTo(outcome === "failed-rule" ? /^8\. / : /^1\. /)), fixedWindow: true });
  }

  // ---- 6. failed runs with their reason ------------------------------------------------
  add({ name: "failed-runs-list", route: "/health-checks/runs", state: "All runs: newest runs of orders-api failed with a recorded reason" });
  for (const [kind, run] of Object.entries(found.failedRuns)) {
    add({ name: `failed-run-${kind}`, route: `/health-checks/${run?.configuration_id}/systems/${run?.system_id}/runs/${run?.id}`, state: `Run detail: ${kind} failure with a recorded reason`, variants: D });
    add({ name: `failed-run-${kind}-list`, route: `/health-checks/${run?.configuration_id}/runs`, state: `Runs of one check: ${kind} failures with a recorded reason` });
  }

  // ---- 7. and 8. ----------------------------------------------------------------------
  add({ name: "slo-unsaved-changes", route: `/slos/${ids.slo}/edit`, state: "SLO editor: leaving with unsaved changes", variants: D, pre: seq(fill('main input[placeholder="99.9"]', "99.5"), press("main a:has-text('SLOs')")), fixedWindow: true });
  for (const [part, share] of [["middle", 0.5], ["bottom", 1]] as const) {
    add({ name: `role-editor-${part}`, route: `/settings/access/role/${ids.role}`, state: `Role editor scrolled to the ${part} of the page`, fixedWindow: true, variants: D, pre: scrollShare(share) });
    add({ name: `role-editor-new-${part}`, route: "/settings/access/role/new", state: `New role scrolled to the ${part} of the page`, fixedWindow: true, pre: scrollShare(share) });
  }

  // ---- 9. call flow step sheets on a phone ------------------------------------------------
  const builder = "/settings/voice/builder/new";
  for (const [kind, existing] of [["Say", false], ["Ask for a key", true], ["Listen", false], ["Pause", false], ["Acknowledge", true], ["Escalate", true], ["Decline", false], ["Hang up", true]] as const) {
    const steps: Step[] = existing ? [tap(new RegExp(`^Edit ${kind}`))] : [tap(/^Add a step/), tap(new RegExp(`^${kind}$`)), openSheet(new RegExp(`^Edit ${kind}`))];
    add({ name: `voice-step-${slug(kind)}`, route: builder, state: `Call flow on a phone: sheet of the step "${kind}"`, variants: ["phone"], pre: seq(...steps), fixedWindow: true });
  }

  // ---- 10. the assistant ---------------------------------------------------------------
  const ask = (text: string): Step => seq(fill('textarea[aria-label="Message the assistant"]', text), tap(/^Send message/), pause(1200));
  const question = "Why does Orders API keep failing? Make it alert later.";
  add({ name: "assistant-tool-call-and-change", route: "/assistant", state: "Assistant: tool calls, one that failed, and a change that waits for approval", variants: D, setup: (page) => stubAssistantTurn({ page, chunks: assistantToolTurn() }), pre: ask(question) });
  add({
    name: "assistant-provider-error",
    route: "/assistant",
    state: "Assistant: the provider answers with an error",
    variants: D,
    setup: (page) => stubAssistantTurn({ page, chunks: [{ type: "start-step" }, { type: "error", errorText: "The AI provider answered 429: too many requests. Wait a minute and try again." }] }),
    pre: ask(question),
  });
  add({ name: "assistant-server-restarting", route: "/assistant", state: "Assistant: the server restarts during an answer", setup: (page) => stubAssistantTurn({ page, chunks: [{ type: "text-delta", id: "t", delta: "Three requests of **Orders API** fail since" }, { type: "data-server-shutdown" }] }), pre: ask(question) });
  add({ name: "assistant-panel-change", route: "/incidents", state: "Assistant side panel: tool calls and a change that waits for approval", setup: (page) => stubAssistantTurn({ page, chunks: assistantToolTurn() }), pre: seq(tap(/^Assistant$/), ask(question)), fixedWindow: true });

  // ---- 11. visible keyboard focus -------------------------------------------------------
  const users = seq(tap(/^Add user/), pause(300));
  const focusPlaces: readonly { place: string; route: string; open?: Step; controls: Readonly<Record<string, string | { selector: string; variants: readonly Variant[] }>> }[] = [
    {
      place: "list",
      route: "/health-checks",
      controls: {
        "nav-link": { selector: "nav a[href='/systems']", variants: ["desktop"] },
        "menu-button": { selector: "header button", variants: ["phone"] },
        search: 'main input[placeholder="Search health checks"]',
        "filter-select": "main [role=combobox]",
        // The phone list is made of cards: no column headers and no table links.
        "column-header": { selector: "main th button", variants: ["desktop"] },
        "row-link": { selector: "main table a", variants: ["desktop"] },
        "row-button": 'main button[aria-label="Edit configuration"]',
        "primary-button": 'main button:has-text("New health check"), main a:has-text("New health check")',
        tab: "main [role=tab][data-state=active], main [role=tab][aria-selected=true]",
      },
    },
    {
      place: "editor",
      route: `/slos/${ids.slo}/edit`,
      controls: {
        "section-link": { selector: 'main button:text-is("Target")', variants: ["desktop"] },
        "text-field": 'main input[placeholder="99.9"]',
        "preset-button": 'main button:text-is("28 days")',
        select: "main [role=combobox]",
        "choice-card": "main [role=radio]",
        switch: "main [role=switch]",
        collapse: 'main button:has-text("Collapse")',
        cancel: 'main button:text-is("Cancel")',
      },
    },
    {
      place: "dialog",
      route: "/settings/access/users",
      open: users,
      controls: {
        "text-field": '[role=dialog] input[placeholder="Jane Doe"]',
        checkbox: "[role=dialog] input[type=checkbox], [role=dialog] [role=checkbox]",
        cancel: '[role=dialog] button:text-is("Cancel")',
        close: '[role=dialog] button:has-text("Close"), [role=dialog] button[aria-label="Close"]',
      },
    },
  ];
  for (const { place, route, open, controls } of focusPlaces) {
    for (const [control, target] of Object.entries(controls)) {
      const { selector, variants } = typeof target === "string" ? { selector: target, variants: M } : target;
      add({ name: `focus-${place}-${control}`, route, state: `Keyboard focus in ${place === "editor" ? "an editor" : `a ${place}`}: ${control.replaceAll("-", " ")}`, fixedWindow: true, variants, pre: seq(...(open ? [open] : []), keyboardFocus(selector)) });
    }
  }

  add({ name: "focus-editor-tab-walk", route: `/slos/${ids.slo}/edit`, state: "Keyboard focus in an editor: where the page stands after tabbing to the unit select", fixedWindow: true, variants: M, pre: tabTo("main [role=combobox]") });

  // ---- 12. public status page -----------------------------------------------------------
  const page = `/statuspage/view/${SUBSCRIBE_PAGE_SLUG}`;
  for (const m of found.maintenances) {
    add({ name: `public-maintenance-${slug(m.status ?? "")}`, route: `/statuspage/view/acme/maintenance/${m.id}`, state: `Public status page: ${m.status} maintenance`, who: "anon", kind: "public", variants: D });
  }
  const email = (value: string) => fill('input[aria-label="Email address"]', value);
  const subscribe = press('button:text-is("Subscribe")');
  add({ name: "public-subscribe-invalid-email", route: page, state: "Subscribe form: an address that is not one", who: "anon", kind: "public", pre: seq(email("alex.example"), subscribe) });
  add({ name: "public-subscribe-nothing-chosen", route: page, state: "Subscribe form: no kind of update chosen", who: "anon", kind: "public", pre: seq(email("alex@example.com"), uncheckAll) });
  add({ name: "public-subscribe-sent", route: page, state: "Subscribe form: sent", who: "anon", kind: "public", variants: D, pre: seq(email("visitor@example.com"), subscribe) });
  const links = { who: "anon" as const, kind: "public" as const, setup: () => resetSubscriberLinks({ databaseUrl, slug: SUBSCRIBE_PAGE_SLUG }) };
  for (const [action, tokens] of [["verify", [["valid", LINK_TOKENS.verify], ["used", LINK_TOKENS.used], ["unknown", LINK_TOKENS.unknown]]], ["unsubscribe", [["valid", LINK_TOKENS.unsubscribe], ["used", LINK_TOKENS.used], ["unknown", LINK_TOKENS.unknown]]]] as const) {
    for (const [state, token] of tokens) {
      add({ ...links, name: `public-${action}-${state}-link`, route: `${page}?${action}=${token}`, state: `Status page opened from a ${state} "${action}" mail link` });
    }
  }
  add({ name: "public-branded-page", route: `/statuspage/view/${BRAND_PAGE_SLUG}`, state: "Public status page with its own logo and color", who: "anon", kind: "public", variants: D, setup: (p) => p.route(BRAND_LOGO_URL, (route) => route.fulfill({ contentType: "image/svg+xml", body: LOGO })).then(() => {}) });

  // ---- 13. Backstage previews --------------------------------------------------------------
  const setupPage = "/settings/backstage-setup";
  add({ name: "backstage-preview-import", route: setupPage, state: "Backstage setup: preview of the catalog import", variants: D, setup: stubBackstagePreviews, pre: seq(choose({ nth: 0, option: /.+/ }), pause(1500)) });
  add({ name: "backstage-preview-team-sync", route: setupPage, state: "Backstage setup: preview of the team sync", variants: D, setup: stubBackstagePreviews, pre: seq(choose({ nth: 1, option: /.+/ }), tap(/^Preview sync/), pause(1500)) });
  add({ name: "backstage-preview-identity", route: setupPage, state: "Backstage setup: dry run of the identity mapping", variants: D, setup: stubBackstagePreviews, pre: seq(choose({ nth: 2, option: /.+/ }), tap(/^Directory key/), tap(/^Run dry run/), pause(1500)) });

  // ---- 14. runs of a real trigger ------------------------------------------------------------
  for (const run of found.triggeredRuns) {
    const key = run.name === LIVE_AUTOMATIONS.recheck ? "mixed-steps" : "stopped";
    add({ name: `triggered-run-${key}`, route: `/automations/${run.automation_id}/runs/${run.id}`, state: key === "mixed-steps" ? "Automation run started by an incident: a succeeded, a failed and a skipped step" : "Automation run started by an incident: stopped at its failed step", variants: D });
  }
  add({ name: "triggered-run-system-tab", route: `/systems/${ids.liveSystem}/automations`, state: "System hub: automation runs this system started" });
  add({ name: "triggered-run-list", route: "/automations/runs", state: "All automation runs, two of them started by an incident" });

  // ---- 15. and 16. charts, wall, artifacts ------------------------------------------------------
  add({ name: "charts-2-5-14-series", route: `/dashboards/${found.series}`, state: "Dashboard with charts of 2, 5 and 14 series", variants: D, waitMs: 2500 });
  add({ name: "charts-2-5-14-series-kiosk", route: `/dashboards/${found.series}?kiosk`, state: "The same charts on a wall screen", variants: ["desktop", "dark"], waitMs: 2500 });
  add({ name: "wall-dashboard-loaded", route: `/triage/wall#${encodeURIComponent(walls.dashboard ?? "undefined")}`, state: "Dashboard wall, fully loaded", who: "anon", variants: D, waitMs: 6000 });
  add({ name: "wall-home-loaded", route: `/triage/wall#${encodeURIComponent(walls.home ?? "undefined")}`, state: "Home wall, fully loaded", who: "anon", variants: D, waitMs: 6000 });
  const recheck = found.triggeredRuns.find((run) => run.name === LIVE_AUTOMATIONS.recheck)?.automation_id;
  add({ name: "automation-artifacts-with-content", route: `/automations/${recheck}/artifacts`, state: "Artifacts of an automation that created some", variants: D });
  add({ name: "automation-artifacts-data-open", route: `/automations/${recheck}/artifacts`, state: "Artifacts: the data of one artifact", pre: tap(/^Show data of/) });

  // ---- a link sent by the product ---------------------------------------------------------------------
  add({ name: "state-chat-link-as-sent", route: `/settings/notifications?linkChannel=${ids.system}`, state: "Notification settings opened from the link a chat button replies with (the address the backend builds)", setup: stubChatLink, fixedWindow: true });

  // ---- a record the reader may not open ---------------------------------------------------------------
  add({ name: "state-denied-record-incident-edit", route: `/incidents/${ids.incidentActive}/edit`, state: "Incident editor: the server refuses the record (403), 10 seconds after opening", setup: (p) => refuse("incident/**/getIncident")(p).then(() => {}), waitMs: 10_000 });
  add({ name: "state-denied-record-policy-edit", route: `/oncall/policies/${ids.policy}`, state: "Escalation policy: the server refuses the record (403), 10 seconds after opening", setup: (p) => refuse("oncall/**/getPolicy")(p).then(() => {}), waitMs: 10_000 });

  return out;
}

/** Focus a control the way the keyboard does, so the browser shows its focus ring. */
function keyboardFocus(selector: string): Step {
  return async (page) => {
    await page.keyboard.press("Tab");
    const control = page.locator(selector).locator("visible=true").first();
    await control.scrollIntoViewIfNeeded({ timeout: 6000 });
    await control.focus({ timeout: 6000 });
    // A sticky save bar can cover the control; the ring itself is what this shot is about.
    await control.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
  };
}

/** Walk with the Tab key alone until the control has the focus, and leave the page where the browser put it. */
function tabTo(selector: string): Step {
  return async (page) => {
    const control = page.locator(selector).locator("visible=true").first();
    for (let presses = 0; presses < 80; presses += 1) {
      await page.keyboard.press("Tab");
      if (await control.evaluate((node) => node === document.activeElement)) {
        await page.waitForTimeout(400);
        return;
      }
    }
    throw new Error(`Tab never reached ${selector}`);
  };
}

async function expandDrawer(page: Page): Promise<void> {
  await page.getByRole("button", { name: /full|expand|maximi|larger/i }).last().click({ timeout: 6000 });
  await page.waitForTimeout(700);
}

async function closeDrawer(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^(Hide test|Close.*)$/ }).last().click({ timeout: 6000 });
  await page.waitForTimeout(600);
}

function scrollTo(text: RegExp): Step {
  return async (page) => {
    await page.locator("main").getByText(text).first().scrollIntoViewIfNeeded({ timeout: 6000 });
    await page.waitForTimeout(500);
  };
}

/** Scroll the page's own scroll area to a share of its height. */
function scrollShare(share: number): Step {
  return async (page) => {
    await page.evaluate((part) => {
      const main = document.querySelector("main");
      const scroller = main && main.scrollHeight > main.clientHeight + 4 ? main : document.scrollingElement;
      scroller?.scrollTo({ top: scroller.scrollHeight * part - (part < 1 ? scroller.clientHeight / 2 : 0) });
    }, share);
    await page.waitForTimeout(700);
  };
}

/** A new step may open its sheet by itself; open it when it did not. */
function openSheet(name: RegExp): Step {
  return async (page) => {
    if (await page.getByRole("dialog").first().isVisible().catch(() => false)) return;
    await tap(name)(page);
  };
}

async function uncheckAll(page: Page): Promise<void> {
  const boxes = page.locator("form input[type=checkbox]:checked");
  for (let left = await boxes.count(); left > 0; left--) await boxes.first().uncheck({ force: true });
  await page.waitForTimeout(400);
}
