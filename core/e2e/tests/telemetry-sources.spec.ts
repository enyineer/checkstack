import type { APIRequestContext, Locator } from "@playwright/test";
import { expect, test } from "@checkstack/test-utils-frontend/playwright";

/**
 * A source without a stream yet: the editor creates the stream on the spot, the
 * token shows once and can be replaced, and the new stream is ready to use.
 */
const NAV_TIMEOUT = 30_000;
const NS = crypto.randomUUID().slice(0, 8);
const STREAM = `Checkout logs ${NS}`;
const SOURCE = `Checkout shipper ${NS}`;

async function orpc<T>({
  request,
  procedure,
  input,
}: {
  request: APIRequestContext;
  procedure: string;
  input: unknown;
}): Promise<T> {
  const res = await request.post(`/api/${procedure}`, { data: { json: input } });
  expect(res.ok(), `${procedure}: HTTP ${res.status()}`).toBeTruthy();
  const body = (await res.json()) as { json?: T };
  return (body.json ?? body) as T;
}

/** A long snippet scrolls in its own box, it never pushes the token out of the dialog. */
async function expectFitsInDialog(dialog: Locator) {
  const overflow = await dialog.evaluate((element) => {
    const right = element.getBoundingClientRect().right;
    return [...element.querySelectorAll("pre, button, input, textarea, code")]
      .filter((child) => !child.closest("pre") || child.tagName === "PRE")
      .filter((child) => child.getBoundingClientRect().right > right + 1)
      .map((child) => child.outerHTML.slice(0, 120));
  });
  expect(overflow).toEqual([]);
}

test.afterAll(async ({ request }) => {
  const { sources } = await orpc<{ sources: { id: string; name: string }[] }>({
    request,
    procedure: "telemetry/listSources",
    input: {},
  });
  for (const source of sources.filter(({ name }) => name === SOURCE)) {
    await orpc({ request, procedure: "telemetry/deleteSource", input: { id: source.id } });
  }
  const { streams } = await orpc<{ streams: { id: string; name: string }[] }>({
    request,
    procedure: "logstream/listStreams",
    input: {},
  });
  for (const stream of streams.filter(({ name }) => name === STREAM)) {
    await orpc({ request, procedure: "logstream/deleteStream", input: { id: stream.id } });
  }
});

test("a source is created together with its stream, and its token shows once", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/settings/telemetry/source/new", { timeout: NAV_TIMEOUT });
  await expect(page.getByRole("heading", { name: "New source" }).first()).toBeVisible({
    timeout: NAV_TIMEOUT,
  });
  // Nothing is marked wrong before the first try to save.
  await expect(page.getByText("Fix the marked fields.")).toHaveCount(0);

  await page.getByText("Send logs (OpenTelemetry or JSON)", { exact: true }).first().click();
  await page.getByRole("textbox", { name: "Name" }).first().fill(SOURCE);

  await page.getByRole("button", { name: "New log stream", exact: true }).click();
  const newStream = page.getByRole("dialog", { name: "New log stream" });
  await newStream.getByRole("textbox", { name: "Name" }).fill(STREAM);
  await newStream.getByRole("button", { name: "Create stream", exact: true }).click();
  await expect(newStream).toBeHidden({ timeout: NAV_TIMEOUT });
  await expect(page.getByRole("combobox", { name: "Logs" })).toContainText(STREAM);

  await page.getByRole("button", { name: "Create source", exact: true }).click();
  const token = page.getByRole("dialog", { name: "Copy your source token now" });
  await expect(token).toBeVisible({ timeout: NAV_TIMEOUT });
  await expect(token.getByText("You will not see it again.")).toBeVisible();
  await expectFitsInDialog(token);
  await token.getByRole("button", { name: "I have saved it", exact: true }).click();

  await page.goto("/settings/telemetry", { timeout: NAV_TIMEOUT });
  const row = page.getByRole("row").filter({ hasText: SOURCE });
  await expect(row).toContainText(STREAM, { timeout: NAV_TIMEOUT });
  await expect(row).toContainText("No data yet");
  await expect(row).not.toContainText("ckls_");
  await row.getByRole("button", { name: /More/ }).click();
  await page.getByRole("menuitem", { name: "Replace token" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: /^Replace/ }).click();
  await expect(token).toBeVisible({ timeout: NAV_TIMEOUT });
  await token.getByRole("button", { name: "I have saved it", exact: true }).click();

  // On the narrowest phone the switch does not cover the name of the source.
  const { streams } = await orpc<{ streams: { id: string; name: string }[] }>({
    request: page.request,
    procedure: "logstream/listStreams",
    input: {},
  });
  const stream = streams.find(({ name }) => name === STREAM);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`/signals/logs/streams/${stream?.id}?tab=sources`, { timeout: NAV_TIMEOUT });
  const name = await page.getByText(SOURCE, { exact: true }).first().boundingBox({ timeout: NAV_TIMEOUT });
  const toggle = await page.getByRole("switch", { name: `Receive data from ${SOURCE}` }).boundingBox();
  if (!name || !toggle) throw new Error("the source row did not render");
  expect(toggle.x >= name.x + name.width || toggle.y >= name.y + name.height).toBe(true);
});
