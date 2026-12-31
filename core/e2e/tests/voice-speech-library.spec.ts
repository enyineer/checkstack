import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser, Locator, Page } from "@playwright/test";
import {
  FIXTURE_AIRGAP_BASE64,
  FIXTURE_AIRGAP_ID,
  FIXTURE_AIRGAP_SIZE,
  FIXTURE_GPL_ID,
  FIXTURE_PERMISSIVE_ID,
  startSpeechFixtureServer,
  type SpeechFixtureServer,
} from "./support/speech-fixture";
import { setDarkAndSettle, setLight } from "./support/theme";
import { ADMIN_STORAGE_STATE } from "./support/auth";

/**
 * The Voices settings page on the real app: install a local engine,
 * the GPL license acknowledgement, per-server status, the default pickers and
 * uninstall.
 *
 * Nothing needs the internet: the backend registers two tiny TEST-ONLY engines
 * (outside production, `CHECKSTACK_SPEECH_FIXTURE_PORT`) whose pinned archive is
 * served by a local fixture server. The download, checksum check, extraction and
 * the per-server report are the real code path. Set `SHOTS_DIR` to save light
 * and dark screenshots at desktop and 375 px width.
 */
test.describe.configure({ mode: "serial" });

const NAV = 30_000;
let fixture: SpeechFixtureServer;

/**
 * Leave the shared instance as this spec found it: every fixture engine
 * uninstalled and the platform's large-file class turned off again (the
 * air-gapped install configures it). Other specs assume large-file storage is
 * unset - storage.spec asserts it - so a leak here is a cross-spec failure that
 * depends on file order. The platform removes the uploaded files itself when
 * the class is turned off, because nothing references them after the uninstall.
 */
async function restoreInstance({
  browser,
  baseURL,
}: {
  browser: Browser;
  baseURL: string | undefined;
}): Promise<void> {
  const admin = await browser.newContext({
    storageState: ADMIN_STORAGE_STATE,
    ...(baseURL === undefined ? {} : { baseURL }),
  });
  try {
    const listed = await admin.request.post("/api/voice/getSpeechLibrary", {
      data: { json: {} },
    });
    expect(listed.ok(), `list library: ${await listed.text()}`).toBeTruthy();
    const { json } = (await listed.json()) as {
      json: { entries: Array<{ meta: { id: string }; installed: boolean }> };
    };
    // The chosen voice outlives an uninstall (it is a preference, not install
    // state). A serial retry after the voice test switched it would otherwise
    // find "High" in use instead of the first voice and fail on that alone.
    const reset = await admin.request.post("/api/voice/setSpeechVoice", {
      data: { json: { entryId: FIXTURE_PERMISSIVE_ID, voiceId: "low" } },
    });
    expect(
      reset.ok(),
      `reset the fixture voice: ${await reset.text()}`,
    ).toBeTruthy();
    for (const entryId of [
      FIXTURE_PERMISSIVE_ID,
      FIXTURE_GPL_ID,
      FIXTURE_AIRGAP_ID,
    ]) {
      if (!json.entries.some((e) => e.meta.id === entryId && e.installed))
        continue;
      const removed = await admin.request.post(
        "/api/voice/uninstallSpeechEntry",
        { data: { json: { entryId } } },
      );
      expect(
        removed.ok(),
        `uninstall ${entryId}: ${await removed.text()}`,
      ).toBeTruthy();
    }
    const off = await admin.request.post("/api/storage/selectAdapter", {
      data: { json: { sizeClass: "large", adapterId: null } },
    });
    expect(
      off.ok(),
      `turn large-file storage off: ${await off.text()}`,
    ).toBeTruthy();
  } finally {
    await admin.close();
  }
}

test.beforeAll(async ({ browser, baseURL }) => {
  fixture = await startSpeechFixtureServer();
  // A serial file is retried from its first test. When an earlier attempt
  // failed with an engine still installed (or large-file storage still on), the
  // "no voice installed yet" and "no large-file storage" tests would fail on
  // every retry for that reason alone: start from a clean instance.
  await restoreInstance({ browser, baseURL });
});
test.afterAll(async ({ browser, baseURL }) => {
  try {
    await restoreInstance({ browser, baseURL });
  } finally {
    await fixture.stop();
  }
});

async function shoot({
  page,
  name,
}: {
  page: Page;
  name: string;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  const widths = [
    { label: "desktop", width: 1440, height: 1000 },
    { label: "mobile-375", width: 375, height: 800 },
  ];
  for (const size of widths) {
    await page.setViewportSize({ width: size.width, height: size.height });
    for (const theme of ["light", "dark"] as const) {
      await (theme === "dark" ? setDarkAndSettle(page) : setLight(page));
      await page.screenshot({
        path: `${dir}/${name}-${size.label}-${theme}.png`,
        fullPage: true,
      });
    }
  }
  await setLight(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
}

/** Screenshot one element at desktop and 375 px, light and dark (long pages are cropped to the relevant section). */
async function shootElement({
  page,
  locator,
  name,
}: {
  page: Page;
  locator: Locator;
  name: string;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  for (const size of [
    { label: "desktop", width: 1440, height: 1000 },
    { label: "mobile-375", width: 375, height: 800 },
  ]) {
    await page.setViewportSize({ width: size.width, height: size.height });
    for (const theme of ["light", "dark"] as const) {
      await (theme === "dark" ? setDarkAndSettle(page) : setLight(page));
      await locator.scrollIntoViewIfNeeded();
      await locator.screenshot({
        path: `${dir}/${name}-${size.label}-${theme}.png`,
      });
    }
  }
  await setLight(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function openDetails(card: Locator): Promise<void> {
  await card.getByRole("button", { name: "Details", exact: true }).click();
}

async function openLibrary(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/settings/voice/speech", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId(`entry-${FIXTURE_PERMISSIVE_ID}`)).toBeVisible({
    timeout: NAV,
  });
}

test("the library lists the engines with requirements, privacy and licenses, and no server is ready yet", async ({
  page,
}) => {
  await openLibrary(page);
  const card = page.getByTestId(`entry-${FIXTURE_PERMISSIVE_ID}`);
  await expect(
    card.getByText("Audio stays on your servers."),
  ).toBeHidden();
  // What decides comes first; the rest waits under one "Details".
  await expect(card.getByTestId(`lead-${FIXTURE_PERMISSIVE_ID}`)).toContainText(
    "Test voice",
  );
  await openDetails(card);
  await expect(
    card.getByText("Audio stays on your servers."),
  ).toBeVisible();
  await expect(card.getByText("1 CPU core, 16 MB RAM")).toBeVisible();
  await expect(card).toContainText("fixture: MIT (free to use)");
  await expect(card.getByRole("button", { name: "Install", exact: true })).toBeEnabled();
  // The built-in entries are there too, grouped.
  await expect(page.getByTestId("entry-flite")).toBeVisible();
  await expect(page.getByTestId("entry-whisper-cpp")).toBeVisible();
  await expect(
    page.getByTestId("entry-openai-compatible-server"),
  ).toBeVisible();
  await expect(page.getByTestId("entry-twilio-native")).toBeVisible();
  // The neural voices come from their own plugin through the public extension points.
  const kokoro = page.getByTestId("entry-kokoro");
  await expect(kokoro).toBeVisible();
  await expect(kokoro).toContainText(
    "2 CPU cores (4 recommended), 1.2 GB RAM on each server that speaks",
  );
  await expect(kokoro).toContainText("Apache-2.0");
  await expect(page.getByTestId("entry-kitten")).toBeVisible();
  // No large-file storage in the test instance: the page says every server downloads for itself.
  await expect(page.getByTestId("storage-note")).toBeVisible();
  // No horizontal scroll on a phone.
  await page.setViewportSize({ width: 375, height: 800 });
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await shoot({ page, name: "speech-library-initial" });
});

/**
 * No engine is vendored: a provider on which Checkstack speaks (the SIP trunk)
 * cannot be activated until a voice is installed or connected. The step "Install
 * a voice" sits above the activate button; one click installs the recommended
 * entry (the tiny fixture engine here), and the button unlocks once it is Ready.
 *
 * The spec does not click the activate button: it is the only thing in the suite
 * that would change the active provider while `voice-acknowledge.spec.ts` (a
 * parallel file) needs the `fake` provider active. The backend refusal and the
 * uninstall block are covered by the router tests.
 */
test("activation is blocked with no voice; one click installs the recommended engine; then it is allowed", async ({
  page,
}) => {
  // The fixture engine is a Linux archive (see library/fixture-entries.ts), so
  // the install can only succeed on a Linux host (CI). On another host the
  // library reports the engine as unavailable for that platform.
  test.skip(
    process.platform !== "linux",
    "the fixture engine archive is Linux-only",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/settings/voice/provider", { waitUntil: "domcontentloaded" });
  const sip = page.getByRole("radio", { name: /SIP trunk/ });
  await expect(sip).toBeVisible({ timeout: NAV });
  await sip.click();

  const step = page.getByTestId("install-voice-step");
  const activate = page.getByRole("button", { name: /Use this provider/ });
  await expect(step).toHaveAttribute("data-state", "no_engine", {
    timeout: NAV,
  });
  await expect(step).toContainText("Required");
  await expect(activate).toBeDisabled();
  await expect(page.getByTestId("activate-blocked-reason")).toContainText(
    "Install a voice first",
  );
  await shoot({ page, name: "install-voice-no-engine" });

  // The installing state, shown by holding the server's report at "installing" for the screenshot only.
  if (process.env.SHOTS_DIR) {
    await page.route(/\/getSpeechLibrary/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        json: {
          entries: {
            meta: { id: string };
            installed: boolean;
            pods: unknown[];
          }[];
        };
      };
      for (const entry of body.json.entries) {
        if (entry.meta.id !== FIXTURE_PERMISSIVE_ID) continue;
        entry.installed = true;
        entry.pods = [
          {
            label: "checkstack-0",
            thisServer: true,
            state: "installing",
            progress: 0.4,
            meetsRequirements: true,
            requirementIssues: [],
          },
          {
            label: "checkstack-1",
            thisServer: false,
            state: "installing",
            meetsRequirements: true,
            requirementIssues: [],
          },
        ];
      }
      await route.fulfill({ response, json: body });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("radio", { name: /SIP trunk/ }).click();
    await expect(step).toHaveAttribute("data-state", "installing", {
      timeout: NAV,
    });
    await expect(activate).toBeDisabled();
    await expect(page.getByTestId("activate-blocked-reason")).toContainText(
      "finish installing",
    );
    await shoot({ page, name: "install-voice-installing" });
    await page.unroute(/\/getSpeechLibrary/);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("radio", { name: /SIP trunk/ }).click();
    await expect(step).toHaveAttribute("data-state", "no_engine", {
      timeout: NAV,
    });
  }

  await step.getByRole("button", { name: "Install", exact: true }).click();
  await expect(step).toHaveAttribute("data-state", "ready_local", {
    timeout: NAV,
  });
  await expect(activate).toBeEnabled();
  await expect(page.getByTestId("activate-blocked-reason")).toHaveCount(0);
  await expect(step).toContainText("Ready");
  await shoot({ page, name: "install-voice-ready" });

  // Remove the engine again so the rest of this file starts from a clean library.
  const res = await page.request.post("/api/voice/uninstallSpeechEntry", {
    data: { json: { entryId: FIXTURE_PERMISSIVE_ID } },
  });
  expect(res.ok(), `uninstall failed: ${await res.text()}`).toBeTruthy();
  await expect(step).toHaveAttribute("data-state", "no_engine", {
    timeout: NAV,
  });
});

test("installing a permissive engine downloads it on this server and shows it ready", async ({
  page,
}) => {
  // The fixture engine archive is Linux-only (library/fixture-entries.ts).
  test.skip(
    process.platform !== "linux",
    "the fixture engine archive is Linux-only",
  );
  await openLibrary(page);
  const card = page.getByTestId(`entry-${FIXTURE_PERMISSIVE_ID}`);
  await card.getByRole("button", { name: "Install", exact: true }).click();
  // The server row turns Ready once the reconciler downloaded and verified the archive.
  const thisServer = card.locator('[data-testid^="pod-"]').first();
  await expect(thisServer).toHaveAttribute("data-state", "ready", {
    timeout: NAV,
  });
  await expect(thisServer).toContainText("(this server)");
  await expect(thisServer).toContainText("Requirements met");
  await expect(card.getByRole("button", { name: "Uninstall" })).toBeVisible();
  expect(fixture.requests).toContain(`/${FIXTURE_PERMISSIVE_ID}.tar.gz`);
});

test("a GPL engine shows the license notice and installs only after the acknowledgement", async ({
  page,
}) => {
  // The fixture engine archive is Linux-only (library/fixture-entries.ts).
  test.skip(
    process.platform !== "linux",
    "the fixture engine archive is Linux-only",
  );
  await openLibrary(page);
  const card = page.getByTestId(`entry-${FIXTURE_GPL_ID}`);
  await card.getByRole("button", { name: "Install", exact: true }).click();
  await expect(card.getByText("Fixture GPL-3.0 notice")).toBeVisible();
  const confirm = card.getByRole("button", {
    name: /^Install Fixture TTS \(GPL\)$/,
  });
  await expect(confirm).toBeDisabled();
  await shoot({ page, name: "speech-library-license" });
  await card
    .getByLabel(/I have read the license notice/)
    .check({ force: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  const thisServer = card.locator('[data-testid^="pod-"]').first();
  await expect(thisServer).toHaveAttribute("data-state", "ready", {
    timeout: NAV,
  });
  // Who accepted and when is recorded and shown.
  await expect(page.getByTestId(`ack-${FIXTURE_GPL_ID}`)).toContainText(
    "License accepted on",
  );
});

test("an installed model voice: preview returns playable audio, and the voice can be switched", async ({
  page,
}) => {
  // Needs the fixture engine the earlier tests install (Linux-only archive).
  test.skip(
    process.platform !== "linux",
    "the fixture engine archive is Linux-only",
  );
  await openLibrary(page);
  const card = page.getByTestId(`entry-${FIXTURE_PERMISSIVE_ID}`);
  const picker = card.getByTestId(`voices-${FIXTURE_PERMISSIVE_ID}`);
  await expect(picker).toBeVisible({ timeout: NAV });
  await expect(
    picker.getByRole("radio", { name: /Low \(fixture\)/ }),
  ).toBeChecked();

  const preview = async (voiceId: string) => {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/previewSpeech") && r.ok()),
      picker.getByTestId(`preview-${FIXTURE_PERMISSIVE_ID}-${voiceId}`).click(),
    ]);
    const body = (await response.json()) as {
      json: {
        audioBase64: string;
        mimeType: string;
        durationMs: number;
        voiceId: string;
      };
    };
    return body.json;
  };
  const high = await preview("high");
  expect(high.mimeType).toBe("audio/wav");
  expect(high.voiceId).toBe("high");
  expect(high.durationMs).toBeGreaterThan(0);
  // A RIFF/WAVE header: the browser can play it.
  expect(
    Buffer.from(high.audioBase64, "base64").subarray(0, 4).toString("ascii"),
  ).toBe("RIFF");
  await expect(
    picker.getByTestId(`preview-${FIXTURE_PERMISSIVE_ID}-high`),
  ).toHaveAttribute("data-phase", "idle", { timeout: NAV });
  const low = await preview("low");
  expect(low.audioBase64).not.toBe(high.audioBase64);

  // Switching voices downloads nothing and survives a reload.
  await picker
    .getByRole("radio", { name: /High \(fixture\)/ })
    .click({ force: true });
  await expect(
    picker.getByRole("radio", { name: /High \(fixture\)/ }),
  ).toBeChecked({ timeout: NAV });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(
    page
      .getByTestId(`voices-${FIXTURE_PERMISSIVE_ID}`)
      .getByRole("radio", { name: /High \(fixture\)/ }),
  ).toBeChecked({ timeout: NAV });
  await expect(
    page.getByTestId(`voices-${FIXTURE_PERMISSIVE_ID}`),
  ).toContainText("In use");
  await shoot({ page, name: "voice-picker" });
});

test("the pronunciations section lists the words of every voice, German ones included", async ({
  page,
}) => {
  await page.goto("/settings/voice/pronunciations", { waitUntil: "domcontentloaded" });
  const words = page
    .locator("#section-pronunciations")
    .getByTestId("pronunciations-builtin")
    .getByRole("listitem");
  await page.getByRole("button", { name: /^Built-in pronunciations/ }).click({ timeout: NAV });
  await expect(words.filter({ hasText: /^Kubernetes$/ })).toHaveCount(1, { timeout: NAV });
  await expect(words.filter({ hasText: /^Home Assistant$/ })).toHaveCount(1);
  await expect(words.filter({ hasText: /^HTTP$/ })).toHaveCount(1);
  await shoot({ page, name: "voice-pronunciations-builtin" });
});

test("pronunciations: add, reject a duplicate, edit, hear, delete", async ({
  page,
}) => {
  // Hearing a word needs the fixture engine the earlier tests install (a
  // Linux-only archive).
  test.skip(
    process.platform !== "linux",
    "the fixture engine archive is Linux-only",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/settings/voice/pronunciations", { waitUntil: "domcontentloaded" });
  const section = page.locator("#section-pronunciations");
  await expect(section).toBeVisible({ timeout: NAV });
  const word = `Zorb${Date.now().toString(36)}`;
  const row = page.getByTestId(`pronunciation-${word.toLowerCase()}`);
  await section.getByLabel("Word").fill(word);
  await section.getByLabel("How it sounds").fill("zorb if eye");
  await section.getByRole("button", { name: "Create pronunciation" }).click();
  await expect(row).toBeVisible({ timeout: NAV });
  await expect(row).toContainText("Sounds like (plain spelling)");
  await expect(row).toContainText("zorb if eye");

  // The same word again (any case) is refused with a message.
  await section.getByLabel("Word").fill(word.toUpperCase());
  await section.getByLabel("How it sounds").fill("other");
  await section.getByRole("button", { name: "Create pronunciation" }).click();
  await expect(section.getByTestId("pronunciation-error")).toContainText(
    "already has a pronunciation",
  );
  await section.getByLabel("Word").fill("");
  await section.getByLabel("How it sounds").fill("");
  await shootElement({ page, locator: section, name: "pronunciations" });

  await row.getByRole("button", { name: `Edit ${word}` }).click();
  await section.getByLabel("How it sounds").fill("zorb ih fy");
  await section.getByRole("button", { name: "Save changes" }).click();
  await expect(row).toContainText("zorb ih fy", { timeout: NAV });

  // Hearing it speaks the word with the saved pronunciation (an audio response from the server).
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/previewSpeech")),
    row.getByTestId(`hear-${word.toLowerCase()}`).click(),
  ]);
  if (response.ok()) {
    expect(
      ((await response.json()) as { json: { mimeType: string } }).json.mimeType,
    ).toBe("audio/wav");
  }

  await row.getByRole("button", { name: `Delete ${word}` }).click();
  await page.getByRole("button", { name: "Delete pronunciation", exact: true }).click();
  await expect(row).toHaveCount(0, { timeout: NAV });
});

test("the Kokoro card and the Install a voice step recommend the natural voice (screenshots)", async ({
  page,
}) => {
  test.skip(!process.env.SHOTS_DIR, "screenshots only");
  // The test instance recommends its fixture voice; show what a real instance shows by editing the response.
  await page.route(/\/getSpeechLibrary/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as {
      json: {
        recommendedVoiceId: string;
        entries: Array<{
          meta: { id: string };
          installed: boolean;
          pods: unknown[];
        }>;
      };
    };
    body.json.recommendedVoiceId = "kokoro";
    for (const entry of body.json.entries) {
      if (entry.meta.id === "kokoro") {
        entry.installed = true;
        entry.pods = [
          {
            label: "checkstack-0",
            thisServer: true,
            state: "ready",
            meetsRequirements: true,
            requirementIssues: [],
          },
          {
            label: "checkstack-1",
            thisServer: false,
            state: "ready",
            meetsRequirements: false,
            requirementIssues: ["Needs 2 CPU cores, this server has 1."],
          },
        ];
      }
    }
    await route.fulfill({ response, json: body });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/settings/voice/speech", { waitUntil: "domcontentloaded" });
  const card = page.getByTestId("entry-kokoro");
  await expect(card).toBeVisible({ timeout: NAV });
  await expect(page.getByTestId("recommended-kokoro")).toBeVisible();
  await shootElement({ page, locator: card, name: "kokoro-card" });
  await page.unroute(/\/getSpeechLibrary/);

  // The step, with Kokoro not installed yet.
  await page.route(/\/getSpeechLibrary/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as {
      json: {
        recommendedVoiceId: string;
        entries: Array<{
          meta: { id: string };
          installed: boolean;
          pods: unknown[];
        }>;
      };
    };
    body.json.recommendedVoiceId = "kokoro";
    for (const entry of body.json.entries) entry.installed = false;
    await route.fulfill({ response, json: body });
  });
  await page.goto("/settings/voice/provider", { waitUntil: "domcontentloaded" });
  await page.getByRole("radio", { name: /SIP trunk/ }).click();
  const step = page.getByTestId("install-voice-step");
  await expect(step).toContainText("Kokoro", { timeout: NAV });
  await expect(step).toContainText("1.2 GB RAM");
  await shootElement({
    page,
    locator: step,
    name: "install-voice-step-kokoro",
  });
  await page.unroute(/\/getSpeechLibrary/);
});

test("the installed engines can be chosen as the default, then uninstalled", async ({
  page,
}) => {
  // Needs the fixture engines the earlier tests install (Linux-only archives).
  test.skip(
    process.platform !== "linux",
    "the fixture engine archive is Linux-only",
  );
  await openLibrary(page);
  await page.getByTestId("vc-default-tts-select").click();
  await page.getByRole("option", { name: "Fixture TTS (permissive)" }).click();
  await expect(page.getByTestId("vc-default-tts-select")).toContainText(
    "Fixture TTS (permissive)",
  );
  await shoot({ page, name: "speech-library-installed" });
  // Reset to automatic, then uninstall both.
  await page.getByTestId("vc-default-tts-select").click();
  await page.getByRole("option", { name: /^Automatic/ }).click();
  for (const id of [FIXTURE_PERMISSIVE_ID, FIXTURE_GPL_ID]) {
    const card = page.getByTestId(`entry-${id}`);
    await card.getByRole("button", { name: "Uninstall" }).click();
    await page.getByRole("button", { name: "Uninstall speech engine", exact: true }).click();
    await expect(
      card.getByRole("button", { name: "Install", exact: true }),
    ).toBeVisible({ timeout: NAV });
  }
});

/**
 * The air-gapped install, last in this serial file because it configures the
 * platform's large-file storage (the other tests above assert there is none).
 * The entry's pinned URL is an unused local port: nothing can be downloaded, so
 * the only way to install it is to upload its file.
 */
async function rpc({
  page,
  plugin,
  proc,
  input,
}: {
  page: Page;
  plugin: string;
  proc: string;
  input: unknown;
}): Promise<void> {
  const res = await page.request.post(`/api/${plugin}/${proc}`, {
    data: { json: input },
  });
  expect(
    res.ok(),
    `${plugin}.${proc}: HTTP ${res.status()} ${await res.text()}`,
  ).toBeTruthy();
}

test.describe("install without internet access (upload the pinned files)", () => {
  const archive = Buffer.from(FIXTURE_AIRGAP_BASE64, "base64");

  test("without large-file storage the upload is disabled and links to the storage settings", async ({
    page,
  }) => {
    await openLibrary(page);
    const card = page.getByTestId(`entry-${FIXTURE_AIRGAP_ID}`);
    await openDetails(card);
    await card
      .getByRole("button", { name: /Install without internet access/ })
      .click();
    await expect(card.getByTestId("upload-needs-storage")).toBeVisible();
    await expect(card.getByRole("link", { name: /Storage/ })).toBeVisible();
    await expect(card.locator('input[type="file"]')).toBeDisabled();
    await shoot({ page, name: "speech-library-upload-no-storage" });
  });

  test("a wrong file is rejected and nothing is stored; the right file is accepted; every server then installs with no network", async ({
    page,
  }) => {
    // The install at the end runs the Linux-only fixture archive.
    test.skip(
      process.platform !== "linux",
      "the fixture engine archive is Linux-only",
    );
    // The admin configures a local folder for large files (Settings > Storage).
    await openLibrary(page);
    const folder = mkdtempSync(path.join(tmpdir(), "e2e-speech-storage-"));
    await rpc({
      page,
      plugin: "storage",
      proc: "saveAdapterConfig",
      input: { adapterId: "storage-local.local", config: { directory: folder } },
    });
    await rpc({
      page,
      plugin: "storage",
      proc: "selectAdapter",
      input: { sizeClass: "large", adapterId: "storage-local.local" },
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    const card = page.getByTestId(`entry-${FIXTURE_AIRGAP_ID}`);
    await expect(card).toBeVisible({ timeout: NAV });
    await openDetails(card);
    await card
      .getByRole("button", { name: /Install without internet access/ })
      .click();
    await expect(card.getByTestId("upload-needs-storage")).toHaveCount(0);
    const file = card.locator('input[type="file"]').first();
    const row = card.locator('[data-testid^="file-"]').first();
    await expect(row).toHaveAttribute("data-uploaded", "false");

    // Same size, different bytes: the pinned SHA-256 does not match.
    const wrong = Buffer.from(archive);
    wrong[wrong.length - 1] = (wrong.at(-1) ?? 0) ^ 0xFF;
    expect(wrong.length).toBe(FIXTURE_AIRGAP_SIZE);
    await file.setInputFiles({
      name: "wrong.tar.gz",
      mimeType: "application/gzip",
      buffer: wrong,
    });
    await expect(row).toContainText(
      "its checksum or size is different",
      { timeout: NAV },
    );
    await expect(row).toHaveAttribute("data-uploaded", "false");
    // Another size is refused before anything is sent.
    await file.setInputFiles({
      name: "short.tar.gz",
      mimeType: "application/gzip",
      buffer: archive.subarray(0, 50),
    });
    await expect(row).toContainText("This is not the right file");
    await shoot({ page, name: "speech-library-upload-rejected" });

    // The right file.
    await file.setInputFiles({
      name: "airgap.tar.gz",
      mimeType: "application/gzip",
      buffer: archive,
    });
    await expect(row).toContainText("Uploaded and verified.", { timeout: NAV });
    await expect(row).toHaveAttribute("data-uploaded", "true", {
      timeout: NAV,
    });
    await shoot({ page, name: "speech-library-upload-accepted" });

    // Install: the pinned URL is unreachable, so this server can only pull from the shared storage.
    await card.getByRole("button", { name: "Install", exact: true }).click();
    const thisServer = card.locator('[data-testid^="pod-"]').first();
    await expect(thisServer).toHaveAttribute("data-state", "ready", {
      timeout: NAV,
    });

    // Uninstall again. Large-file storage stays configured for the next test; afterAll turns it off (the
    // uploaded file is unreferenced by then, so the platform cleans it up as part of turning the class off).
    await card.getByRole("button", { name: "Uninstall" }).click();
    await page.getByRole("button", { name: "Uninstall speech engine", exact: true }).click();
    await expect(
      card.getByRole("button", { name: "Install", exact: true }),
    ).toBeVisible({ timeout: NAV });
  });

  test("the whisper card: model picker, per-server state and the upload list", async ({
    page,
  }) => {
    await openLibrary(page);
    const card = page.getByTestId("entry-whisper-cpp");
    await expect(
      card.getByRole("radio", { name: /Whisper base, English only/ }),
    ).toBeVisible();
    await card
      .getByRole("radio", { name: /Whisper base, English only/ })
      .check({ force: true });
    await openDetails(card);
    await card
      .getByRole("button", { name: /Install without internet access/ })
      .click();
    // Large-file storage is configured by the previous test: the six model files (three English, three multilingual) can be uploaded.
    await expect(card.locator('[data-testid^="file-"]')).toHaveCount(6);
    await card.scrollIntoViewIfNeeded();
    await shoot({ page, name: "whisper-card" });
  });

  test("the TinyASR card: search the language packs; installed, downloading and failed packs", async ({
    page,
  }) => {
    await openLibrary(page);
    const card = page.getByTestId("entry-tinyasr");
    const packs = card.getByTestId("packs-tinyasr");
    await expect(packs.getByRole("listitem")).toHaveCount(38);
    await packs.getByLabel("Search languages").fill("German");
    await expect(packs.getByRole("listitem")).toHaveCount(1);
    await expect(packs.getByTestId("pack-fr-de")).toContainText(
      "French and German",
    );
    await expect(
      packs.getByRole("button", { name: "Install French and German" }),
    ).toBeEnabled();
    await card.scrollIntoViewIfNeeded();
    await shootElement({ page, locator: card, name: "tinyasr-search" });
    await packs.getByLabel("Search languages").fill("");

    // Downloading real packs needs the internet: the states are shown by
    // answering the library request with them.
    await page.route(/\/getSpeechLibrary/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        json: {
          entries: {
            meta: { id: string };
            installed: boolean;
            packs: {
              id: string;
              installed: boolean;
              suggested: boolean;
              servers: unknown[];
            }[];
          }[];
        };
      };
      const server = { label: "checkstack-0", thisServer: true };
      for (const entry of body.json.entries) {
        if (entry.meta.id !== "tinyasr") continue;
        entry.installed = true;
        const states: Record<string, object> = {
          "fr-de": { ...server, state: "ready" },
          "nl-sv-no-da-is-af": {
            ...server,
            state: "installing",
            progress: 0.4,
          },
          "gu-bn-pa-si-or-as": {
            ...server,
            state: "failed",
            reason: "The server could not reach huggingface.co.",
          },
        };
        for (const pack of entry.packs) {
          const state = states[pack.id];
          pack.installed = state !== undefined;
          pack.servers = state === undefined ? [] : [state];
          pack.suggested = pack.id === "en-ru-uk" || pack.id === "fr-de";
        }
        entry.packs.sort(
          (a, b) => Number(b.installed) - Number(a.installed),
        );
      }
      await route.fulfill({ response, json: body });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(packs.getByTestId("pack-fr-de")).toContainText("Installed", {
      timeout: NAV,
    });
    await expect(packs).toContainText("Downloading, 40%");
    await expect(packs).toContainText("could not reach");
    await expect(
      card.getByTestId("add-suggested-tinyasr"),
    ).toContainText("Install 1 language pack");
    await card.scrollIntoViewIfNeeded();
    await shootElement({ page, locator: card, name: "tinyasr-states" });
    await page.unroute(/\/getSpeechLibrary/);
  });
});
