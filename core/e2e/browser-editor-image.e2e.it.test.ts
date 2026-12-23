/**
 * The browser check EDITOR against a REAL browser: the checkstack-browser image
 * running the app, a Postgres, a small web app on the host, and the real editor
 * driven with Playwright. Nothing is faked: Test steps launches Chromium inside
 * the image's script sandbox, and the screenshots, element boxes, suggested
 * locators and page snapshot the editor shows come from that run.
 *
 * It pastes a Chrome Recorder export, binds the password to a secret, runs
 * Test steps, opens a step drawer (screenshot + outline), breaks a locator to
 * get "Use suggested target", uses Pick on page, and looks at the screenshot
 * strip in the run viewer.
 *
 * GUARD: skipped unless CHECKSTACK_BROWSER_IMAGE_E2E names the image to run
 * (for example `checkstack-browser:local`, built with `docker build -f
 * Dockerfile.browser -t checkstack-browser:local .`). Excluded from
 * `bun run test` like every `*.it.test.*`. Run it explicitly:
 *
 *   CHECKSTACK_BROWSER_IMAGE_E2E=checkstack-browser:local \
 *     bun test --timeout 600000 core/e2e/browser-editor-image.e2e.it.test.ts
 *
 * Set CHECKSTACK_BROWSER_IMAGE_E2E_SHOTS=<dir> to save screenshots of the
 * drawer, the picker and the run viewer there.
 *
 * Prerequisites: Docker, Playwright's Chromium (`bun run playwright:install`).
 * The container runs with the tuned seccomp profile, `systempaths=unconfined`
 * and /dev/net/tun, as in the run-browser-checks guide.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { chromium, expect as pw, type Browser, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { startTestApp, TEST_APP_PASSWORD, type TestApp } from "../../plugins/healthcheck-browser-backend/src/testing/test-app";

const IMAGE = process.env.CHECKSTACK_BROWSER_IMAGE_E2E;
const SHOTS = process.env.CHECKSTACK_BROWSER_IMAGE_E2E_SHOTS;
const REPO_ROOT = path.resolve(import.meta.dir, "..", "..");
const SECCOMP = path.join(REPO_ROOT, "deploy/seccomp/checkstack-userns.json");
const RECORDING = readFileSync(
  path.join(REPO_ROOT, "plugins/healthcheck-browser-common/src/__fixtures__/recorder-login.json"),
  "utf8",
);
const NS = Date.now().toString(36);
const POSTGRES = `checkstack-bi-pg-${NS}`;
const APP = `checkstack-bi-app-${NS}`;
const TIMEOUT = 600_000;

async function docker(...args: string[]): Promise<string> {
  const proc = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`docker ${args.join(" ")} failed: ${err}`);
  return out.trim();
}

async function freePort(): Promise<number> {
  const server = Bun.serve({ port: 0, fetch: () => new Response("") });
  const port = server.port ?? 0;
  await server.stop(true);
  return port;
}

async function waitFor(url: string, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(1000);
  }
  throw new Error(`${url} did not become ready in ${ms} ms`);
}

/** The recording, retargeted at the local web app (URL, account and heading). */
function recordingFor(appUrl: string): string {
  return RECORDING.replaceAll("https://app.example.com", appUrl)
    .replaceAll("alice@example.com", "monitor@example.com")
    .replaceAll("Welcome back", "Welcome back, Monitor");
}

describe.skipIf(!IMAGE)("browser check editor in the browser image", () => {
  let app: TestApp | undefined;
  let browser: Browser | undefined;
  let baseUrl = "";

  afterAll(async () => {
    await browser?.close().catch(() => {});
    app?.stop();
    await docker("rm", "-fv", APP, POSTGRES).catch(() => {});
  });

  const shot = async (page: Page, name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.waitForTimeout(700); // let a sliding drawer settle
    await page.screenshot({ path: path.join(SHOTS, `real-${name}.png`) });
  };

  it(
    "imports a recording, tests it, fixes a broken locator and picks an element",
    async () => {
      app = startTestApp({ hostname: "0.0.0.0" });
      const appPort = app.port;
      const pgPort = await freePort();
      const port = await freePort();
      baseUrl = `http://localhost:${port}`;

      await docker(
        "run", "-d", "--name", POSTGRES, "-e", "POSTGRES_USER=checkstack", "-e", "POSTGRES_PASSWORD=checkstack",
        "-e", "POSTGRES_DB=checkstack", "-p", `${pgPort}:5432`, "postgres:16-alpine",
      );
      for (let i = 0; i < 60; i += 1) {
        try {
          await docker("exec", POSTGRES, "pg_isready", "-U", "checkstack");
          break;
        } catch {
          await Bun.sleep(1000);
        }
      }
      await docker(
        "run", "-d", "--name", APP, "-p", `${port}:3000`,
        "--add-host", "host.docker.internal:host-gateway",
        "--security-opt", `seccomp=${SECCOMP}`, "--security-opt", "systempaths=unconfined",
        // On an AppArmor host (Ubuntu CI) Docker's default profile denies the
        // mounts bwrap makes; Docker Desktop's VM has no AppArmor.
        ...(process.platform === "linux" ? ["--security-opt", "apparmor=unconfined"] : []),
        "--device", "/dev/net/tun",
        "-e", `DATABASE_URL=postgresql://checkstack:checkstack@host.docker.internal:${pgPort}/checkstack`,
        "-e", `BASE_URL=${baseUrl}`,
        "-e", `ENCRYPTION_MASTER_KEY=${"ab".repeat(32)}`,
        "-e", "BETTER_AUTH_SECRET=browser-image-e2e-secret-0123456789",
        IMAGE as string,
      );
      await waitFor(`${baseUrl}/.checkstack/ready`, 240_000).catch(async (error) => {
        console.log(await docker("logs", "--tail", "40", APP).catch(() => "no logs"));
        throw error;
      });

      // The web app, as the sandboxed browser reaches it: a literal IP, because
      // the browser's own network namespace has no /etc/hosts of the container,
      // so `host.docker.internal` does not resolve there (Linux CI).
      const resolved = await docker(
        "run", "--rm", "--add-host", "host.docker.internal:host-gateway", "alpine", "getent", "ahostsv4", "host.docker.internal",
      );
      const hostIp = resolved.trim().split(/\s+/)[0];
      if (!hostIp) throw new Error(`cannot resolve the host address: ${resolved}`);
      const target = `http://${hostIp}:${appPort}`;

      browser = await chromium.launch();
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      page.setDefaultTimeout(60_000);
      page.on("request", (request) => {
        if (request.url().includes("testNow")) console.log("[testNow]", (request.postData() ?? "").slice(0, 1500));
      });
      page.on("pageerror", (error) => console.log("[page error]", error.message));

      const failed = async (error: unknown): Promise<never> => {
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, "real-FAILED.png") }).catch(() => {});
        }
        console.log("[test-error]", await page.getByTestId("test-error").innerText().catch(() => "none"));
        console.log("[url]", page.url(), (await page.locator("body").innerText().catch(() => "")).slice(0, 600));
        throw error;
      };
      try {
      // --- onboarding and a secret ---------------------------------------------
      await page.goto(baseUrl);
      await page.waitForURL(/\/auth\/onboarding$/);
      await page.locator("#name").fill("Image Admin");
      await page.locator("#email").fill("image-admin@checkstack.local");
      await page.locator("#password").fill("Sup3rSecretPw!");
      await page.locator("#confirmPassword").fill("Sup3rSecretPw!");
      await page.getByRole("button", { name: "Complete setup" }).click();
      await page.waitForURL((url) => url.pathname === "/");
      await page.goto(`${baseUrl}/settings/secrets`);
      // A fresh install asks about usage reporting once; the e2e harness switches it off, the image does not.
      await page
        .getByRole("button", { name: "Don't share" })
        .click({ timeout: 15_000 })
        .catch(() => {});
      await page.getByRole("heading", { name: "Secrets", level: 1 }).first().waitFor();
      await page.getByRole("button", { name: "New secret" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel(/^Name/).fill("test_app_password");
      await dialog.getByLabel(/^Value/).fill(TEST_APP_PASSWORD);
      await dialog.getByRole("button", { name: "Create secret" }).click();
      await pw(dialog).toBeHidden();

      // --- import ----------------------------------------------------------------
      await page.goto(`${baseUrl}/health-checks/new`);
      await page.getByRole("radio", { name: /Browser flow/ }).click();
      // This image has a browser: no "cannot run" notice.
      await page.getByTestId("recording-onramp").waitFor();
      await pw(page.getByTestId("browser-unavailable")).toHaveCount(0);
      await page.getByRole("button", { name: "Paste recording" }).click();
      await page.getByLabel("Recording JSON").fill(recordingFor(target));
      await page.getByRole("dialog").getByRole("button", { name: "Import" }).click();
      const review = page.getByTestId("import-review");
      await review.getByRole("button", { name: /^Secret:/ }).click();
      await page.getByRole("option", { name: "test_app_password", exact: true }).click();
      await review.getByTestId("import-apply").click();
      const editor = page.getByTestId("browser-steps-editor");
      await editor.waitFor();
      await page.getByLabel(/^Name/).first().fill(`Browser image check ${NS}`);

      // --- Test steps --------------------------------------------------------------
      await editor.getByRole("button", { name: "Test steps" }).click();
      await page.locator("[data-step-badge='passed']").first().waitFor({ timeout: 120_000 });
      await pw(page.locator("[data-step-badge='passed']")).toHaveCount(5);
      await pw(page.locator("[data-step-badge='failed']")).toHaveCount(0);

      // A step drawer: the screenshot and the outlined element.
      await page.locator("[data-step-badge='passed']").nth(3).click();
      const drawer = page.getByTestId("browser-step-result");
      await drawer.getByRole("img").first().waitFor();
      await pw(drawer.getByTestId("element-outline")).toHaveCount(1);
      await shot(page, "step-drawer");
      await page.keyboard.press("Escape");

      // The run viewer: the screenshots as one strip.
      await page.getByRole("button", { name: "Test", exact: true }).click();
      const panel = page.getByRole("region", { name: "Test" });
      await page.getByRole("button", { name: "Maximize the test panel" }).click();
      await panel.getByRole("tab", { name: /Screenshots/ }).first().click();
      await panel.getByTestId("image-strip").waitFor();
      // The strip fills in as the captures load: wait for it, don't count once.
      // One tile per step, and on this flow every tile is a real picture (a
      // screenshot that cannot be kept would show a "No screenshot: ..." tile).
      const strip = panel.getByTestId("image-strip");
      await pw(strip.getByRole("listitem")).toHaveCount(5, { timeout: 20_000 });
      await pw(strip.locator("img")).toHaveCount(5, { timeout: 20_000 });
      await pw(strip.getByTestId("image-omitted")).toHaveCount(0);
      await shot(page, "run-viewer-strip");
      await page.getByRole("button", { name: "Close the test panel" }).click();

      // --- break a locator, get a suggestion ----------------------------------------
      // The heading step: its recorded fallback (`main > h1`) matches nothing on this page either.
      await editor.getByText(/Wait for heading/).click();
      await editor.getByLabel("Accessible name").fill("Welcome home");
      await editor.getByRole("button", { name: "Test steps" }).click();
      await page.locator("[data-step-badge='failed']").first().waitFor({ timeout: 120_000 });
      await page.locator("[data-step-badge='failed']").first().click();
      const failing = page.getByTestId("browser-step-result");
      await pw(failing.getByTestId("match-count")).toHaveText("No element matches");
      await failing.getByTestId("suggestions").waitFor();
      await shot(page, "failing-drawer");
      await failing.getByRole("button", { name: "Use suggested target" }).first().click();
      await page.keyboard.press("Escape");
      await editor.getByRole("button", { name: "Test steps" }).click();
      await pw(page.locator("[data-step-badge='passed']")).toHaveCount(5, { timeout: 120_000 });

      // --- Pick on page ------------------------------------------------------------------
      await editor.getByText(/Wait for heading/).click(); // close the heading card
      await editor.getByText(/Click button 'Sign in'/).click();
      await editor.getByRole("button", { name: /Pick on page/ }).click();
      const picker = page.getByTestId("snapshot-picker");
      await picker.getByTestId("picker-surface").waitFor({ timeout: 120_000 });
      await shot(page, "picker");
      await picker.getByRole("list", { name: "Elements on the page" }).getByRole("button", { name: /Sign in/ }).first().click();
      await pw(editor.getByTestId("target-summary")).toContainText("Sign in");
      await shot(page, "picked-target");
      } catch (error) {
        await failed(error);
      }
    },
    TIMEOUT,
  );
});
