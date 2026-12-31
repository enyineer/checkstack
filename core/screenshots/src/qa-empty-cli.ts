import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { bootBackend } from "./boot.ts";
import { ADMIN, REPO_ROOT } from "./config.ts";
import type { Page } from "@playwright/test";
import { AREAS, areaOf } from "./capture/qa-areas.ts";
import { loadInventory } from "./capture/qa-report.ts";
import { createRunner, type QaEntry } from "./capture/qa-shoot.ts";
import { onboardSession } from "./seed/client.ts";

/**
 * Empty-state capture: a second backend on a fresh database (only the onboarded
 * admin). Run with CHECKSTACK_SHOTS_PORT=3201 SHOTS_INSTANCE_NAMESPACE=shots-empty
 * (SHOTS_EMPTY_ONLY=onboarding stops after the first-run pages)
 * next to a held `SHOTS_SET=qa` instance, which supplies the Postgres container.
 */
const hold = JSON.parse(await readFile(path.join(REPO_ROOT, ".screenshots", "hold.json"), "utf8")) as { databaseUrl: string };
const admin = new pg.Client({ connectionString: hold.databaseUrl });
await admin.connect();
await admin.query("drop database if exists checkstack_empty");
await admin.query("create database checkstack_empty");
const emptyUrl = hold.databaseUrl.replace(/\/[^/]+$/, "/checkstack_empty");
const backend = await bootBackend({ databaseUrl: emptyUrl });
try {
  const early = await createRunner({ label: "onboarding" });
  const onboarding = (name: string, route: string, state: string, pre?: (p: Page) => Promise<void>): QaEntry => ({ area: AREAS.I, name, route, state, who: "anon", variants: ["desktop", "phone", "dark"], kind: "public", pre });
  await early.shoot([
    onboarding("onboarding-first-run", "/auth/onboarding", "First-run onboarding on a fresh instance (before the admin exists)"),
    onboarding("onboarding-empty-submit", "/auth/onboarding", "First-run onboarding with touched empty fields (the submit button stays disabled)", async (p) => { await p.locator("input:visible").first().click(); await p.keyboard.press("Tab"); await p.keyboard.press("Tab"); await p.keyboard.press("Tab"); await p.waitForTimeout(900); }),
    onboarding("onboarding-weak-password", "/auth/onboarding", "First-run onboarding with a weak password", async (p) => {
      const boxes = p.locator("input:visible");
      await boxes.nth(0).fill("Alex Rivera");
      await boxes.nth(1).fill("alex@acme.dev");
      await boxes.nth(2).fill("weak");
      await boxes.nth(2).blur();
      await p.waitForTimeout(900);
    }),
  ]);
  // The error keeps the instance empty: the answer is made up. The success is
  // real for each variant, after the admin of the previous one is removed.
  const fillForm = async (p: Page) => {
    const boxes = p.locator("input:visible");
    for (const [index, value] of [ADMIN.name, ADMIN.email, ADMIN.password, ADMIN.password].entries()) await boxes.nth(index).fill(value);
    await p.waitForTimeout(400);
    await p.locator("button[type=submit]").click();
    await p.waitForTimeout(900);
  };
  await early.shoot([
    {
      ...onboarding("onboarding-server-error", "/auth/onboarding", "First-run onboarding: the server cannot create the account", fillForm),
      setup: async (p) => {
        await p.route("**/api/auth/**/completeOnboarding", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ defined: false, code: "INTERNAL_SERVER_ERROR", status: 500, message: "Internal server error" }) }));
      },
    },
    onboarding("onboarding-passwords-differ", "/auth/onboarding", "First-run onboarding: the two passwords differ", async (p) => {
      const boxes = p.locator("input:visible");
      for (const [index, value] of [ADMIN.name, ADMIN.email, ADMIN.password, `${ADMIN.password}x`].entries()) await boxes.nth(index).fill(value);
      await p.locator("button[type=submit]").click({ timeout: 2000 }).catch(() => {});
      await p.waitForTimeout(700);
    }),
  ]);
  const fresh = new pg.Client({ connectionString: emptyUrl });
  await fresh.connect();
  // This database holds nothing but the admin: every row that names a user goes with it.
  const removeAdmin = () => fresh.query(`truncate plugin_auth."user" cascade`);
  for (const variant of ["desktop", "phone", "dark"] as const) {
    await removeAdmin();
    await early.shoot([{ ...onboarding("onboarding-success", "/auth/onboarding", "First-run onboarding: the account is created", fillForm), variants: [variant] }]);
    await removeAdmin();
    await early.shoot([{ ...onboarding("onboarding-success-after-5s", "/auth/onboarding", "First-run onboarding: where the new admin ends up", async (p) => { await fillForm(p); await p.waitForTimeout(5000); }), variants: [variant] }]);
  }
  await removeAdmin();
  await fresh.end();
  await early.close();
  if (process.env.SHOTS_EMPTY_ONLY !== "onboarding") {
    await onboardSession();
    // Every parameter-free route of the app, derived from the plugin registry,
    // on an instance with no data: the empty state of every list and dashboard.
    const inventory = await loadInventory();
    const routes = [...new Set(["/", ...inventory.routes.filter((r) => r.chrome === "app" && !r.path.includes(":")).map((r) => r.path)])];
    const entries: QaEntry[] = routes.map((route) => {
      const name = `empty-${route.replaceAll(/[^a-z0-9]+/gi, "-").replaceAll(/^-|-$/g, "") || "home"}`;
      return { area: AREAS[areaOf({ route, name })], name, route, state: `Fresh instance (no data): ${route}`, variants: ["desktop", "phone", "dark"] as const, kind: "state" };
    });
    const runner = await createRunner({ label: "empty" });
    try { await runner.shoot(entries); } finally { await runner.close(); }
  }
} finally {
  await backend.stop();
  await admin.query("drop database if exists checkstack_empty with (force)");
  await admin.end();
}
