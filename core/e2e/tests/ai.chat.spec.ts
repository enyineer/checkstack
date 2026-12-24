import { test, expect, type Page } from "@checkstack/test-utils-frontend/playwright";
import { setDarkAndSettle, setLight } from "./support/theme";

/**
 * The assistant with answers, in a real browser. No model is called: the
 * browser answers the assistant's own reads and the chat endpoint, so this
 * covers what a person sees (layout on a phone, a failed answer, a proposed
 * change), never the agent loop (`agent-runner.test.ts` covers that).
 */
const at = "2026-07-01T09:00:00.000Z";
const chat = (id: string, title: string) => ({
  id,
  title,
  integrationId: "conn-1",
  model: "gpt-5-mini",
  permissionMode: "approve",
  createdAt: at,
  updatedAt: at,
});
const CHATS = [
  chat("c1", "Why is checkout slow since the release on Tuesday evening"),
  chat("c2", "Backups of the billing database"),
];
const REASON =
  "The AI connection answered with an error (HTTP 400): The request is longer than this model can read. Choose a larger model, or start a new chat with a shorter question.";

const QUESTION = "Is checkout up?";
const ANSWER = "Checkout is up again.";

const sse = (chunks: unknown[]): string =>
  [...chunks.map((chunk) => JSON.stringify(chunk)), "[DONE]"]
    .map((data) => `data: ${data}\n\n`)
    .join("");

/** Serve the assistant's reads and `answers` (one per turn); returns the sent turns. */
async function serveAssistant({ page, answers }: { page: Page; answers: unknown[][] }) {
  const turns: Array<Record<string, unknown>> = [];
  const reads: Record<string, unknown> = {
    listChatIntegrations: {
      integrations: [
        {
          connectionId: "conn-1",
          name: "Company AI in the Berlin data center",
          defaultModel: "gpt-5-mini",
          availableModels: ["gpt-5"],
        },
      ],
    },
    listConversations: { conversations: CHATS },
    listSkills: { skills: [] },
    getToolTitles: {
      titles: { "healthcheck.update": "Update health check", "catalog.listSystems": "List systems" },
    },
    createConversation: chat("c3", "New"),
  };
  for (const [procedure, json] of Object.entries(reads)) {
    await page.route(new RegExp(String.raw`/api/ai/(v\d+/)?${procedure}(\?|$)`), async (route) => {
      const archived =
        procedure === "listConversations" &&
        decodeURIComponent(`${route.request().url()} ${route.request().postData() ?? ""}`).includes(
          '"archived":true',
        );
      await route.fulfill({ json: { json: archived ? { conversations: [] } : json } });
    });
  }
  await page.route(/\/api\/ai\/chat$/, async (route) => {
    turns.push(route.request().postDataJSON());
    await route.fulfill({
      contentType: "text/event-stream",
      body: sse(answers.shift() ?? [{ type: "text-delta", delta: "Done." }]),
    });
  });
  return turns;
}

const box = (page: Page) => page.getByRole("textbox", { name: "Message the assistant" });

async function ask({ page, text }: { page: Page; text: string }) {
  await expect(box(page)).toBeEnabled({ timeout: 30_000 });
  await box(page).fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}

const overflow = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );

/** Light and dark pictures when SHOTS_DIR is set (CI leaves it unset). */
async function shoot({ page, name }: { page: Page; name: string }) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await setLight(page);
  await page.screenshot({ path: `${dir}/${name}-light.png` });
  await setDarkAndSettle(page);
  // Rows inside a sheet change color one after the other (nested transitions).
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${dir}/${name}-dark.png` });
  await setLight(page);
}

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone-390", width: 390, height: 844 },
  { name: "phone-320", width: 320, height: 640 },
] as const;

for (const size of SIZES) {
  test.describe(`assistant, ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });
    const phone = size.width < 1024;

    test("starts with the message box, the old chats are one tap away", async ({ page }) => {
      await serveAssistant({ page, answers: [] });
      await page.goto("/assistant", { waitUntil: "domcontentloaded" });
      await expect(box(page)).toBeEnabled({ timeout: 30_000 });
      await expect(box(page)).toBeInViewport({ ratio: 1 });
      const old = page.getByRole("button", { name: CHATS[1].title, exact: true });
      if (phone) {
        await expect(old).toHaveCount(0);
        await shoot({ page, name: `assistant-${size.name}` });
        await page.getByRole("button", { name: /Your chats/ }).click();
      }
      await expect(old).toBeVisible();
      await shoot({ page, name: `assistant-chats-${size.name}` });
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test("a failed answer is said once, in full, and can be tried again", async ({ page }) => {
      const turns = await serveAssistant({
        page,
        answers: [
          [{ type: "error", errorText: REASON }],
          [{ type: "text-delta", delta: ANSWER }],
        ],
      });
      await page.goto("/assistant", { waitUntil: "domcontentloaded" });
      await ask({ page, text: QUESTION });
      const reason = page.getByText(REASON);
      await expect(reason).toHaveCount(1);
      expect(
        await reason.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      const again = page.getByRole("button", { name: "Try again" });
      await expect(again).toBeInViewport();
      await shoot({ page, name: `assistant-error-${size.name}` });
      await again.click();
      await expect(page.getByText(ANSWER)).toBeVisible();
      await expect(page.getByText(QUESTION)).toHaveCount(1);
      await expect(reason).toHaveCount(0);
      expect(turns.map((turn) => turn.retry)).toEqual([undefined, true]);
    });

    test("a proposed change is said in words, old and new", async ({ page }) => {
      await serveAssistant({
        page,
        answers: [
          [
            { type: "text-delta", delta: "I can make it run less often." },
            { type: "tool-input-available", toolCallId: "t0", toolName: "catalog.listSystems" },
            {
              type: "tool-output-error",
              toolCallId: "t0",
              errorText: "You do not have access to the systems of the team Payments and billing",
            },
            { type: "tool-input-available", toolCallId: "t1", toolName: "healthcheck.update" },
            {
              type: "tool-output-available",
              toolCallId: "t1",
              output: {
                __confirm: true,
                toolName: "healthcheck.update",
                effect: "mutate",
                summary: 'Change the check "Checkout API"',
                token: "propose:a.b",
                payload: { intervalSeconds: 120 },
                changes: [
                  { label: "Runs every", before: "1 minute", after: "2 minutes" },
                  {
                    label: "URL",
                    before: "https://checkout.example.com/health",
                    after: "https://checkout.example.com/api/v2/health/ready",
                  },
                ],
                expiresAt: "2099-01-01T00:00:00Z",
              },
            },
          ],
        ],
      });
      await page.goto("/assistant", { waitUntil: "domcontentloaded" });
      await ask({ page, text: "Check checkout less often" });
      await expect(page.getByText("Changes data")).toBeVisible();
      const before = page.getByText("1 minute", { exact: true });
      const after = page.getByText("2 minutes", { exact: true });
      await expect(before).toBeVisible();
      await expect(after).toBeVisible();
      if (phone) {
        // Both at one moment: the chat may still be scrolling to the end.
        const { top, bottom } = await page
          .getByRole("listitem")
          .filter({ hasText: "Runs every" })
          .evaluate((row) => ({
            top: row.querySelector("del")!.getBoundingClientRect().top,
            bottom: row.querySelector("ins")!.getBoundingClientRect().top,
          }));
        expect(bottom).toBeGreaterThan(top);
      }
      await expect(page.getByRole("button", { name: "Apply" })).toBeVisible();
      await shoot({ page, name: `assistant-change-${size.name}` });
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test("the skill editor fits the screen and guards unsaved text", async ({ page }) => {
      await page.goto("/automations/assistant/skills/new", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "New skill", level: 1 })).toBeVisible({
        timeout: 30_000,
      });
      await page.getByRole("textbox", { name: /^Name/ }).fill("Incident commander");
      await shoot({ page, name: `skill-editor-${size.name}` });
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(page.getByRole("alertdialog").or(page.getByRole("dialog"))).toBeVisible();
    });
  });
}
