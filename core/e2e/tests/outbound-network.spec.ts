import {
  test,
  expect,
  type Page,
} from "@checkstack/test-utils-frontend/playwright";
import {
  makeSelfSigned,
  startStubServer,
  type StubServer,
} from "./support/outbound-stubs";
import { setDarkAndSettle, setLight } from "./support/theme";

/**
 * Settings > Platform > Outbound network: trusted certificates (a private key
 * is refused, a certificate is checked and trusted, the TLS test validates only
 * while it is trusted), mirror rules (save, per-rule test against a local
 * mirror), the download URL test, the mirror fallback switch, the offline
 * bundle empty state, and the page on a phone.
 *
 * The backend reaches the stubs below over localhost. The spec restores what it
 * changed (certificate, rule, switch), so it is data-isolated.
 */

test.describe.configure({ mode: "serial", timeout: 90_000 });
test.use({ viewport: { width: 1440, height: 1000 }, colorScheme: "light" });

const NAV = 30_000;
const material = makeSelfSigned({ commonName: "E2E Corporate Root CA" });
let tlsServer: StubServer;
let mirror: StubServer;

test.beforeAll(async () => {
  tlsServer = await startStubServer({
    tls: { key: material.key, cert: material.cert },
  });
  mirror = await startStubServer();
});

test.afterAll(async () => {
  await tlsServer.stop();
  await mirror.stop();
});

async function shot({
  page,
  name,
}: {
  page: Page;
  name: string;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

async function darkShot({
  page,
  name,
}: {
  page: Page;
  name: string;
}): Promise<void> {
  if (!process.env.SHOTS_DIR) return;
  await setDarkAndSettle(page);
  await shot({ page, name });
  await setLight(page);
}

async function openPage(page: Page): Promise<void> {
  await page.goto("/settings/outbound-proxy", { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { name: "Trusted certificates" }),
  ).toBeVisible({
    timeout: NAV,
  });
}

test("the page has its sections", async ({ page }) => {
  await openPage(page);
  for (const name of [
    "Proxy",
    "Trusted certificates",
    "Mirrors",
    "When a mirror fails",
    "Test a connection",
    "Offline bundle",
  ]) {
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  await shot({ page, name: "outbound-network-overview-light" });
  await darkShot({ page, name: "outbound-network-overview-dark" });
});

test("a pasted private key is refused with a clear message", async ({
  page,
}) => {
  await openPage(page);
  await page
    .getByLabel("Certificate (PEM)")
    .fill(`${material.cert}\n${material.key}`);
  await page.getByRole("button", { name: "Check certificate" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "PRIVATE KEY" }),
  ).toBeVisible({
    timeout: NAV,
  });
  await shot({ page, name: "outbound-network-private-key-refused" });
});

test("a certificate is checked, trusted, makes the TLS test validate, and can be removed", async ({
  page,
}) => {
  await openPage(page);

  // Without the certificate the TLS test does not validate.
  await page.getByLabel("Server", { exact: true }).fill("127.0.0.1");
  await page.getByLabel("Port").fill(String(tlsServer.port));
  await page.getByRole("button", { name: "Test certificate" }).click();
  await expect(page.getByText("The certificate is not trusted")).toBeVisible({
    timeout: NAV,
  });
  await expect(page.getByText("E2E Corporate Root CA").first()).toBeVisible();
  await shot({ page, name: "outbound-network-tls-untrusted" });

  // Paste, check, trust.
  await page.getByLabel("Certificate (PEM)").fill(material.cert);
  await page.getByRole("button", { name: "Check certificate" }).click();
  await expect(page.getByText("Found 1 certificate")).toBeVisible({
    timeout: NAV,
  });
  await expect(page.getByText(material.fingerprint256).first()).toBeVisible();
  await shot({ page, name: "outbound-network-certificate-preview" });
  await page.getByRole("button", { name: "Trust this certificate" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible({
    timeout: NAV,
  });
  await expect(
    page.getByRole("button", { name: "Remove E2E Corporate Root CA" }),
  ).toBeVisible({
    timeout: NAV,
  });
  await shot({ page, name: "outbound-network-certificate-trusted-light" });
  await darkShot({ page, name: "outbound-network-certificate-trusted-dark" });

  // Now the same host validates (no restart).
  await page.getByRole("button", { name: "Test certificate" }).click();
  await expect(
    page.getByText(
      "The certificate is trusted.",
    ),
  ).toBeVisible({
    timeout: NAV,
  });

  // Remove it again.
  await page
    .getByRole("button", { name: "Remove E2E Corporate Root CA" })
    .click();
  await page.getByRole("button", { name: "Stop trusting" }).click();
  await expect(page.getByText("No extra certificates.")).toBeVisible({
    timeout: NAV,
  });
});

test("a mirror rule saves, tests against the mirror, and shows in the download URL test", async ({
  page,
}) => {
  await openPage(page);
  const mirrorBase = `http://127.0.0.1:${mirror.port}`;

  await page.getByRole("button", { name: "Add rule" }).click();
  await page.getByLabel("Name").first().fill("E2E mirror");
  await page
    .getByLabel("When the address starts with")
    .fill("http://upstream.e2e.invalid");
  await page
    .getByLabel("Use this address instead")
    .fill(`${mirrorBase}/m`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible({
    timeout: NAV,
  });

  await page
    .getByLabel("Address to test")
    .fill("http://upstream.e2e.invalid/pkg/file.bin");
  await page.getByRole("button", { name: "Test this rule" }).click();
  await expect(page.getByTestId("probe-verdict").first()).toContainText(
    "Reachable (200",
    {
      timeout: NAV,
    },
  );
  expect(mirror.requests.at(-1)?.path).toBe("/m/pkg/file.bin");
  expect(mirror.requests.at(-1)?.method).toBe("HEAD");
  await shot({ page, name: "outbound-network-mirror-tested-light" });
  await darkShot({ page, name: "outbound-network-mirror-tested-dark" });

  // The download URL test shows the effective chain: mirror first, then the original.
  await page
    .getByLabel("Download address", { exact: true })
    .fill("http://upstream.e2e.invalid/pkg/file.bin");
  await page.getByRole("button", { name: "Test download" }).click();
  await expect(page.getByText("Try 2")).toBeVisible({ timeout: NAV });
  await expect(page.getByText("Mirror: E2E mirror").first()).toBeVisible();
  await expect(page.getByText("Original address").first()).toBeVisible();
  await shot({ page, name: "outbound-network-download-chain" });

  // Restore: remove the rule.
  await page.getByRole("button", { name: "Remove rule 1" }).click();
  await page.getByRole("button", { name: "Remove rule" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("No mirror rules.")).toBeVisible({
    timeout: NAV,
  });
});

test("the mirror fallback switch saves and the offline bundle lists the pinned downloads", async ({
  page,
}) => {
  await openPage(page);
  const toggle = page.getByRole("switch", {
    name: "Use the original address when a mirror fails",
  });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(
    page.getByText("the original address of a mirrored file is never contacted"),
  ).toBeVisible({ timeout: NAV });
  await shot({ page, name: "outbound-network-fallback-off" });
  await toggle.click();
  await expect(
    page.getByText("Checkstack then tries the original address"),
  ).toBeVisible({
    timeout: NAV,
  });
  // The speech files are grouped by what they belong to. Each file says in
  // words what it is, with its address and checksum behind "Details".
  const bundle = page.getByRole("region", { name: "Offline bundle" });
  await expect(bundle.getByText(/^\d+ files, .* MB, Apache-2.0$/).first()).toBeVisible();
  await bundle.getByRole("button", { name: /^Kokoro (?!\(German\))/ }).click();
  await expect(bundle.getByText(/^Voice Heart \(female\), American English/)).toBeVisible();
  await bundle.getByRole("button", { name: "Details" }).first().click();
  await expect(bundle.getByText(/^[0-9a-f]{64}$/).first()).toBeVisible();
  await expect(
    bundle.getByRole("button", { name: "File list (JSON)" }),
  ).toBeEnabled();
});

test("the page fits a phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openPage(page);
  await page.getByRole("button", { name: "Add rule" }).click();
  await shot({ page, name: "outbound-network-mobile" });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  // Discard the unsaved rule.
  await page.getByRole("button", { name: "Discard changes" }).click();
});
