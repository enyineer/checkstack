import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";

/**
 * A REAL notification, delivered through the `voice` channel, is acknowledged
 * by a key press: end to end on the real backend and database.
 *
 * The voice platform's `fake` provider stands in for the phone network (it is
 * registered outside production only): it "answers" and presses 1. Everything
 * else is real: the notification pipeline mints the acknowledge handle, the
 * voice strategy queues a call, the place-call worker runs it, the platform's
 * interpreter turns the key press into an `acknowledge` outcome, and that
 * resolves the handle through the notification platform's direct-acknowledge
 * path - exactly like the Acknowledge button in a chat message - which runs
 * `triage.acknowledgeSystem` as the dialed person. The spec asserts the system
 * ends up acknowledged by the admin.
 *
 * The follow-up is read in the `all` scope: the default scope is "My teams"
 * as soon as the caller belongs to a team that owns systems, and the other
 * specs of a parallel run create such teams for the same admin, which would
 * move this namespaced system (it has no team) out of the default scope. The
 * system carries an open incident, because triage drops an acknowledgement of a
 * system with no current problem the next time anyone reads Home.
 *
 * Data-isolated: namespaced system, no global assertions. It does change the
 * active phone provider (nothing else in the suite places calls).
 */
test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM_NAME = `Voice ack ${NS}`;
/** As people write it. It is stored like this and cleaned up for the call. */
const NUMBER = "+49 151 1234 5678";

async function orpc<T = Record<string, unknown>>({
  request,
  plugin,
  proc,
  input,
}: {
  request: APIRequestContext;
  plugin: string;
  proc: string;
  input?: unknown;
}): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: { json: input ?? {} },
  });
  const text = await res.text();
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`,
  ).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

/*
 * What the phone receives is chosen on the same page. That check lives in this
 * file because both tests change the admin's one phone preference.
 */
async function shot({ page, name }: { page: Page; name: string }): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

/** The header row of the phone card; only that card is ever opened here. */
const phoneCard = (page: Page) =>
  page
    .getByText("Phone call", { exact: true })
    .first()
    .locator('xpath=ancestor::*[.//button[@aria-label="Channel settings"]][1]');

test("the phone card starts on on-call alerts only and keeps a wider choice", async ({
  page,
  request,
}) => {
  await orpc({
    request,
    plugin: "notification",
    proc: "updateDeliveryStrategy",
    input: { strategyId: "voice.voice", enabled: true, config: { locale: "en" } },
  });
  // Start from the channel's default, whatever an earlier spec chose.
  await orpc({
    request,
    plugin: "notification",
    proc: "setUserDeliveryPreference",
    input: { strategyId: "voice.voice", enabled: false, filter: null },
  });

  await page.goto("/settings/notifications", { waitUntil: "domcontentloaded" });
  const card = phoneCard(page);
  await expect(card.getByText("On-call alerts only")).toBeVisible({ timeout: 30_000 });
  await card.getByRole("button", { name: "Channel settings" }).click();
  await expect(page.getByText(/On-call alerts always come through/)).toBeVisible();
  // The suggested time zone alone is no unsaved change.
  await expect(page.getByRole("combobox", { name: /Time zone/ })).not.toContainText("Not set");
  await expect(page.getByText("Unsaved changes")).toHaveCount(0);
  await shot({ page, name: "desktop-phone-default" });

  await page.getByRole("combobox", { name: "What to send here" }).click();
  await page.getByRole("option", { name: "On-call and what you follow" }).click();
  await page.getByRole("combobox", { name: "Minimum importance" }).click();
  await page.getByRole("option", { name: "Critical", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Also tell me when it is over" })).not.toBeChecked();
  await shot({ page, name: "desktop-phone-unsaved" });

  const saved = page.waitForResponse((response) =>
    response.url().includes("setUserDeliveryPreference"),
  );
  // The number's bar comes first; the choice's own bar is the last one.
  await page.getByRole("button", { name: "Save changes" }).last().click();
  const answer = await saved;
  expect(answer.ok()).toBeTruthy();

  await page.reload({ waitUntil: "domcontentloaded" });
  const reloaded = phoneCard(page);
  // The card's summary is put together from parts.
  await expect(reloaded.getByText(/Critical only/)).toBeVisible({ timeout: 30_000 });
  await reloaded.getByRole("button", { name: "Channel settings" }).click();
  await expect(page.getByRole("combobox", { name: "Minimum importance" })).toContainText(
    "Critical",
  );
  await shot({ page, name: "desktop-phone-saved" });

  await page.setViewportSize({ width: 360, height: 780 });
  await expect(page.getByRole("combobox", { name: "What to send here" })).toBeVisible();
  await shot({ page, name: "mobile-phone-saved" });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a key press on a phone call acknowledges the notification it was placed for", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  // The voice platform: the fake provider presses 1; the voice channel is on and the admin has a number.
  await orpc({
    request,
    plugin: "voice",
    proc: "setProviderConfig",
    input: { providerId: "voice.fake", config: { script: "1" } },
  });
  await orpc({
    request,
    plugin: "voice",
    proc: "setActiveProvider",
    input: { providerId: "voice.fake" },
  });
  await orpc({
    request,
    plugin: "notification",
    proc: "updateDeliveryStrategy",
    input: {
      strategyId: "voice.voice",
      enabled: true,
      config: { locale: "en" },
    },
  });
  // The number is entered on the page.
  await page.goto("/settings/notifications", { waitUntil: "domcontentloaded" });
  await page
    .getByText("Phone call", { exact: true })
    .first()
    .locator('xpath=ancestor::*[.//button[@aria-label="Channel settings"]][1]')
    .getByRole("button", { name: "Channel settings" })
    .click({ timeout: 30_000 });
  await page.getByLabel(/^Phone number or SIP address/).fill(NUMBER);
  const saved = page.waitForResponse((response) =>
    response.url().includes("setUserDeliveryPreference"),
  );
  await page.getByRole("button", { name: "Save changes" }).click();
  const answer = await saved;
  expect(answer.ok()).toBeTruthy();
  const channels = await orpc<Array<{ strategyId: string; userConfig?: unknown }>>({
    request,
    plugin: "notification",
    proc: "getUserDeliveryChannels",
  });
  expect(channels.find((channel) => channel.strategyId === "voice.voice")?.userConfig).toEqual({
    phoneNumber: NUMBER,
    // Filled in from the browser, so calls can say local times.
    timeZone: expect.any(String),
  });
  await orpc({
    request,
    plugin: "notification",
    proc: "setUserDeliveryPreference",
    input: {
      strategyId: "voice.voice",
      enabled: true,
      // A phone rings for on-call alerts only until its owner widens it, and
      // this spec calls about something the admin follows.
      filter: { send: "everything", minImportance: "info", includeRecoveries: true },
    },
  });

  // A system the admin follows, so a notification about it reaches the admin.
  const system = await orpc<{ id: string }>({
    request,
    plugin: "catalog",
    proc: "createSystem",
    input: { name: SYSTEM_NAME },
  });
  // The system has a current problem (an open incident). An acknowledgement of a
  // system with NOTHING wrong is stale by definition, and triage deletes stale
  // acknowledgements whenever anybody reads Home (`getIssues`): any parallel
  // spec that opens Home would then erase the very acknowledgement this spec
  // waits for, depending on timing.
  await orpc({
    request,
    plugin: "incident",
    proc: "createIncident",
    input: {
      title: `Checkout is failing ${NS}`,
      severity: "major",
      systemIds: [system.id],
    },
  });
  const alertTypes = await orpc<
    Array<{ alertTypeId: string; followableOn: string[] }>
  >({
    request,
    plugin: "notification",
    proc: "listAlertTypes",
  });
  const alertType = alertTypes.find((entry) =>
    entry.followableOn.includes("catalog.system"),
  );
  expect(
    alertType,
    "an alert type that can be followed on a system",
  ).toBeTruthy();
  await orpc({
    request,
    plugin: "notification",
    proc: "setFollow",
    input: {
      targetTypeId: "catalog.system",
      resourceKey: system.id,
      setting: { mode: "follow", alertTypeIds: null, minImportance: "info" },
    },
  });

  // Not acknowledged yet.
  const before = await orpc<{ tasks: Array<{ kind: string; title: string }> }>({
    request,
    plugin: "triage",
    proc: "getMyTasks",
    input: { scope: "all" },
  });
  expect(JSON.stringify(before.tasks)).not.toContain(SYSTEM_NAME);

  // The real notification, with an Acknowledge action (the same one chat buttons use).
  await orpc({
    request,
    plugin: "notification",
    proc: "notifyFollowers",
    input: {
      alertTypeId: alertType!.alertTypeId,
      about: [{ targetTypeId: "catalog.system", resourceKey: system.id }],
      title: `Checkout is failing ${NS}`,
      subjects: [{ kind: "catalog.system", id: system.id, name: SYSTEM_NAME }],
      body: "Error rate above 20 percent.",
      importance: "critical",
      acknowledge: {
        actionId: "triage.acknowledge",
        params: { systemIds: [system.id] },
      },
      idempotencyKey: `voice-ack-${NS}`,
    },
  });

  // The call is placed asynchronously by the worker; the key press resolves the handle.
  await expect(async () => {
    const after = await orpc<{ tasks: Array<{ kind: string; title: string }> }>(
      {
        request,
        plugin: "triage",
        proc: "getMyTasks",
        input: { scope: "all" },
      },
    );
    expect(JSON.stringify(after.tasks)).toContain(SYSTEM_NAME);
  }).toPass({ timeout: 45_000, intervals: [500, 1000, 2000] });
});
