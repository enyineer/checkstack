import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * Spoken answers and assistant-written speech in the call builder, and the
 * Voices section of the settings, on the real app.
 *
 * What is real: the builder, the voice backend (status, the preview procedure,
 * its fallback when no AI connection is configured) and the settings page with
 * the real status of the speech engine and model on the machine under test.
 * What is stubbed: only the list of "recent problems" the preview offers (the
 * test instance has none), by answering the problems list request.
 *
 * Nothing here downloads the speech model (about 490 MB).
 */
test.describe.configure({ mode: "serial" });

const NAV = 30_000;

async function shot({
  page,
  name,
}: {
  page: Page;
  name: string;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (dir)
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

test("the whisper card is a library card with a model picker", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/voice/speech", { waitUntil: "domcontentloaded" });
  const section = page;
  await expect(
    section
      .getByText(
        "How calls speak, and how they understand spoken answers.",
      )
      .first(),
  ).toBeVisible({ timeout: NAV });
  await expect(section.getByTestId("entry-whisper-cpp")).toBeVisible();
  // Both pinned models are offered, one of them is marked as the fit for this machine.
  await expect(
    section.getByRole("radio", { name: /Whisper small, English only/ }),
  ).toBeVisible();
  await expect(
    section.getByRole("radio", { name: /Whisper base, English only/ }),
  ).toBeVisible();
  await expect(section.getByText("Recommended for this server").first()).toBeVisible();
  // One mechanism: the whisper card is an ordinary library card (Install, Uninstall, per-server state),
  // with a missing engine program reported on the card instead of a second set of buttons.
  const card = section.getByTestId("entry-whisper-cpp");
  await expect(
    card.getByRole("button", {
      name: /Enable speech recognition|Remove the model/,
    }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Install", exact: true }),
  ).toBeVisible();
  await section
    .getByRole("radio", { name: /Whisper small, English only/ })
    .scrollIntoViewIfNeeded();
  await shot({ page, name: "voice-settings-speech-recognition" });
});

test("the assistant section says no AI connection is chosen and offers no pick that does not exist", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/voice/assistant", { waitUntil: "domcontentloaded" });
  const section = page.locator("#section-assistant");
  await expect(
    section.getByText("Which AI connection calls use to write speech"),
  ).toBeVisible({ timeout: NAV });
  await expect(section.getByText("AI connection for calls")).toBeVisible();
  await expect(section.getByText("AI wording is off")).toBeVisible();
  // The test instance has no AI connection: say so, and where to add one.
  await expect(section.getByText(/No AI connection exists yet/)).toBeVisible();
  await expect(section.getByRole("link", { name: "Integrations" })).toBeVisible();
  await section.scrollIntoViewIfNeeded();
  await shot({ page, name: "voice-settings-assistant" });
});

test("previews an assistant-written node with a recent problem and marks the fallback", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The versioned path (`/api/problems/v1/...`) and its permanent unversioned alias.
  await page.route(/\/api\/problems\/(v\d+\/)?listProblems/, async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        json: {
          total: 1,
          problems: [
            {
              id: "e2e-problem-1",
              kindId: "healthcheck.failing",
              kindLabel: "Health check",
              icon: "Activity",
              title: "Checkout API failing",
              summary: "Error rate 12 percent",
              severity: "critical",
              state: "open",
              systemId: null,
              environmentId: null,
              openedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
              lastBadAt: new Date().toISOString(),
              recoveringSince: null,
              closeAt: null,
              closedAt: null,
              flapCount: 0,
              flapStartedAt: null,
              occurrence: 1,
              responderUserId: null,
              responderName: null,
              href: "/problems/e2e-problem-1",
            },
          ],
        },
      }),
    });
  });
  await page.goto("/settings/voice/builder/new", {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByRole("heading", { name: "New call flow", level: 1 }),
  ).toBeVisible({ timeout: NAV });

  // A Say node, written by the assistant.
  await page.getByRole("button", { name: "Add step: Say" }).click();
  await page.getByRole("switch", { name: /Written by the assistant/ }).click();
  await page
    .locator("#vc-say-instruction")
    .fill("Briefly describe what happened and what is affected.");
  await page
    .locator("#vc-say-fallback")
    .fill("A problem was detected on {{system.name}}.");

  const preview = page.getByRole("region", {
    name: "Preview with a recent problem",
  });
  await expect(preview).toBeVisible();
  await expect(
    preview.getByText("Checkout API failing (critical, open)"),
  ).toBeVisible();
  await preview.getByRole("button", { name: "Preview text" }).click();
  // The test instance has no AI connection: the fallback is what a call would say, and it is marked.
  await expect(preview.getByText("Fallback text", { exact: true })).toBeVisible(
    { timeout: NAV },
  );
  await expect(
    preview.getByText("This is what a call would say now."),
  ).toBeVisible();
  await expect(
    preview.getByText(/No AI connection is configured|assistant/i).first(),
  ).toBeVisible();
  await preview.scrollIntoViewIfNeeded();
  await shot({ page, name: "voice-builder-assistant-preview" });
});

test("a listen node shows spoken answers, the assistant mode and what spoken answers need", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/voice/builder/new", {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByRole("heading", { name: "New call flow", level: 1 }),
  ).toBeVisible({ timeout: NAV });

  await page.getByRole("button", { name: "Add step: Listen" }).click();

  await expect(page.getByText("Spoken answers", { exact: true })).toBeVisible();
  const toggle = page.getByRole("switch", {
    name: /Let the assistant understand other answers/,
  });
  await expect(toggle).toBeVisible();
  await expect(page.getByText(/cannot change anything/)).toBeVisible();
  // The speech time budget is there at once, with the platform default; the
  // assistant's own budget only appears once the assistant mode is on.
  await expect(page.getByLabel(/Time to hear the answer/)).toHaveValue("10");
  await expect(page.getByLabel(/Time for the assistant/)).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(page.getByLabel(/Time for the assistant/)).toHaveValue("12");
  await toggle.scrollIntoViewIfNeeded();
  await shot({ page, name: "voice-builder-listen-step" });
  await page
    .getByText("Spoken answers", { exact: true })
    .scrollIntoViewIfNeeded();
  await shot({ page, name: "voice-builder-listen-phrase-hints" });
});
