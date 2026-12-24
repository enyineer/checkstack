/**
 * Full external-plugin E2E: scaffold → pack → install into a REAL running
 * Checkstack instance via the Plugin Manager UI → verify it loads.
 *
 * Distinct from `scaffold-matrix.it.test.ts` (which boots the dev
 * SERVER): this boots the real backend + built SPA on a port (same launcher the
 * e2e suite uses), then drives a browser through the actual install wizard
 * (tarball upload + typed confirmation) and asserts:
 *
 *  1. the packaged plugin installs and its backend loads (`POST /api/widget/*`),
 *  2. the plugin's FRONTEND works (its route/nav entry + page render), incl.
 *     the host's shared Monaco editor mounting inside the plugin page,
 *  3. the co-loaded CORE plugins still work (frontend nav + backend API) - i.e.
 *     installing the external plugin didn't break the platform.
 *
 *  4. the rest of a plugin's life, each step followed by a restart on an empty
 *     disk, as a container gets one: a secret field stays encrypted, an upgrade
 *     with a migration keeps the data, a broken version leaves the old one
 *     running, a taken plugin id is refused, and uninstall and reinstall keep or
 *     delete the data as asked.
 *
 * The fast twin of (4), without npm and a browser, is
 * `core/backend/src/integration/plugin-lifecycle.it.test.ts`.
 *
 * The instance's plugin install (`bun install` under the runtime dir) is pointed
 * at the same throwaway Verdaccio that holds the freshly-published workspace, so
 * the plugin's `@checkstack/*` deps resolve to versions the instance is running.
 *
 * Heavy (publish + full install + backend boot + browser); gated behind
 * `CHECKSTACK_E2E_INSTALL=1`, needs Postgres + the repo `.env`, and the frontend
 * must be built (`bun run --filter @checkstack/frontend build`).
 */
import { afterAll, beforeAll, describe, it } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
// Playwright's `expect` carries the web-first locator assertions (`toBeVisible`,
// `toHaveURL`, …) and also handles value assertions (`toBe`, `toEqual`); using
// it throughout keeps one assertion surface under bun:test's runner.
import { chromium, expect, type Browser, type Page } from "@playwright/test";
import { SQL } from "bun";
import { scaffoldStandaloneWorkspace, localSiblingNames } from "./scaffold-standalone";
import { createNpmViewResolver } from "./npm-view-resolver";
import {
  addPriorityColumn,
  addSecretStrategy,
  breakInit,
  repackAs,
  setVersion,
} from "./test/plugin-versions";
import {
  DEFAULT_REGISTRY_URL,
  buildVerdaccioConfig,
  buildNpmrc,
  ciRegistryToken,
  createRegistryUser,
  discoverWorkspacePackages,
  publishWorkspacePackages,
  findMonorepoRoot,
  startVerdaccio,
  type RegistryHandle,
} from "./local-registry";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE_NAME = "widget";
const PASCAL_NAME = "Widget";
/** The name people see. A plugin that declares none gets one from its id. */
const TITLE = "Widget";
const PLUGIN_ID = "widget";
const PACKAGE_SCOPE = "checkstackit";
const INSTANCE_PORT = 3199;
const INSTANCE_URL = `http://localhost:${INSTANCE_PORT}`;
const E2E_DB_NAME = "checkstack_e2e_extplugin";
const PRIMARY = `@${PACKAGE_SCOPE}/${BASE_NAME}-backend`;
const SECRET = "s3cr3t-feed-token";
const ADMIN = {
  name: "E2E Admin",
  email: "e2e-admin@example.com",
  password: "E2eAdminPassw0rd!",
};

function run({
  command,
  args,
  cwd,
  env,
  timeoutMs = 600_000,
}: {
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): { status: number; stdout: string; stderr: string } {
  const r = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: r.status ?? 1,
    stdout: r.stdout ?? "",
    stderr: `${r.stderr ?? ""}${r.error ? r.error.message : ""}`,
  };
}

/**
 * Replace the scaffolded frontend page with a minimal one that renders a
 * `CodeEditor` UNCONDITIONALLY. The scaffold default does not use the editor,
 * so without this the E2E would not exercise the shared-Monaco path at all.
 *
 * Why a full rewrite (not a surgical insert): the scaffold page gates its body
 * behind `<PageLayout loading={isLoading}>` and an early error-return, so an
 * editor placed inside it only renders once the plugin's `listItems` query
 * resolves - coupling the editor assertion to query timing. Rendering the
 * editor unconditionally tests exactly what we care about: a runtime plugin
 * resolving the host's shared editor. If the host failed to provide it, the
 * consume-only (`import: false`) share would throw and crash the page rather
 * than silently hide the editor. The page name MUST match the route loader in
 * `src/index.tsx` (`${pascalName}ListPage`).
 */
function injectCodeEditor({
  frontendDir,
  pascalName,
}: {
  frontendDir: string;
  pascalName: string;
}): void {
  const pagePath = path.join(
    frontendDir,
    "src",
    "components",
    `${pascalName}ListPage.tsx`,
  );
  if (!fs.existsSync(pagePath)) {
    throw new Error(
      `injectCodeEditor: expected scaffolded page at ${pagePath} - update ` +
        "this patch to match the frontend page template.",
    );
  }
  const page = [
    'import { PageLayout, CodeEditor } from "@checkstack/ui";',
    "",
    `export const ${pascalName}ListPage = () => (`,
    `  <PageLayout title="${pascalName}">`,
    '    <div data-testid="plugin-code-editor">',
    '      <CodeEditor',
    '        value="const probe = 1;"',
    '        language="typescript"',
    '        minHeight="120px"',
    "        onValueChange={() => {}}",
    "      />",
    "    </div>",
    "  </PageLayout>",
    ");",
    "",
  ].join("\n");
  fs.writeFileSync(pagePath, page);
}

/** Recursively collect dist filenames that look like bundled Monaco / workers. */
function findBundledMonaco({ frontendDir }: { frontendDir: string }): string[] {
  const dist = path.join(frontendDir, "dist");
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/monaco|codingame|\.worker/i.test(entry.name)) {
        hits.push(path.relative(dist, p));
      }
    }
  };
  if (fs.existsSync(dist)) walk(dist);
  return hits;
}

/** True if the built frontend references the shared `@checkstack/ui/code-editor`. */
function distReferencesSharedEditor({
  frontendDir,
}: {
  frontendDir: string;
}): boolean {
  const dist = path.join(frontendDir, "dist");
  if (!fs.existsSync(dist)) return false;
  const stack = [dist];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(p);
      else if (/\.(js|mjs|json)$/.test(entry.name)) {
        const text = fs.readFileSync(p, "utf8");
        // The bare shared key, or MF's mangled loadShare virtual name for it
        // (`@checkstack/ui/code-editor` → ...code_mf_2_editor...).
        if (text.includes("code-editor") || text.includes("code_mf_2_editor")) {
          return true;
        }
      }
    }
  }
  return false;
}

async function poll<T>({
  fn,
  timeoutMs,
  intervalMs = 1000,
}: {
  fn: () => Promise<T | undefined>;
  timeoutMs: number;
  intervalMs?: number;
}): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await fn();
    if (result !== undefined) return result;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return undefined;
}

describe.skipIf(!process.env.CHECKSTACK_E2E_INSTALL)(
  "external plugin install (real instance + UI)",
  () => {
    let monorepoRoot: string;
    let tmpRoot: string;
    let cacheDir: string;
    let npmrcPath: string;
    let registryUrl: string;
    let ownedRegistry: RegistryHandle | undefined;
    let instance: ChildProcess | undefined;
    let runtimeDir: string;
    let page: Page;
    const tarballs = new Map<string, string>();
    let browser: Browser | undefined;
    let instanceLog = "";

    beforeAll(async () => {
      monorepoRoot = findMonorepoRoot({ from: HERE });

      const distIndex = path.join(monorepoRoot, "core", "frontend", "dist", "index.html");
      if (!fs.existsSync(distIndex)) {
        throw new Error(
          `Frontend is not built (${distIndex} missing). Run \`bun run --filter @checkstack/frontend build\` first.`,
        );
      }

      tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ext-install-"));
      // The instance's own disk for installed plugins, so a run never sees what
      // an earlier one installed, and a restart can start with an empty one.
      runtimeDir = path.join(tmpRoot, "runtime-plugins");
      cacheDir = path.join(tmpRoot, "bun-cache");
      fs.mkdirSync(cacheDir, { recursive: true });
      registryUrl = process.env.CHECKSTACK_SCAFFOLD_REGISTRY ?? DEFAULT_REGISTRY_URL;
      npmrcPath = path.join(tmpRoot, ".npmrc");

      // 1. Verdaccio + publish the workspace (so both the scaffold AND the
      //    instance's plugin-install resolve the current versions).
      if (process.env.CHECKSTACK_SCAFFOLD_REGISTRY) {
        fs.writeFileSync(npmrcPath, buildNpmrc({ registryUrl, token: ciRegistryToken() }));
      } else {
        const storageDir = path.join(tmpRoot, "verdaccio-storage");
        const configPath = path.join(tmpRoot, "verdaccio.yaml");
        fs.mkdirSync(storageDir, { recursive: true });
        fs.writeFileSync(configPath, buildVerdaccioConfig({ storageDir }));
        ownedRegistry = await startVerdaccio({ configPath, url: registryUrl });
        const token = await createRegistryUser({ url: registryUrl });
        fs.writeFileSync(npmrcPath, buildNpmrc({ registryUrl, token }));
        const packages = discoverWorkspacePackages({ monorepoRoot });
        const outcomes = publishWorkspacePackages({
          packages,
          registryUrl,
          npmrcPath,
          env: { ...process.env, BUN_INSTALL_CACHE_DIR: cacheDir },
        });
        const failed = outcomes.filter((o) => o.status !== 0);
        expect(
          failed,
          `publish failures:\n${failed.map((f) => `${f.name}: ${f.stderr}`).join("\n")}`,
        ).toEqual([]);
      }

      // 2. Scaffold the plugin (resolver → Verdaccio), install, pack a bundle.
      const workspaceDir = path.join(tmpRoot, BASE_NAME);
      const resolveVersion = createNpmViewResolver({
        registry: registryUrl,
        localSiblings: localSiblingNames({ baseName: BASE_NAME, packageScope: PACKAGE_SCOPE, layout: "packages" }),
      });
      await scaffoldStandaloneWorkspace({
        rootDir: workspaceDir,
        baseName: BASE_NAME,
        description: "Widget e2e plugin",
        packageScope: PACKAGE_SCOPE,
        ownership: { author: "Ada", license: "MIT" },
        layout: "packages",
        resolveVersion,
      });
      const backendDir = path.join(workspaceDir, "packages", `${BASE_NAME}-backend`);
      const frontendDir = path.join(workspaceDir, "packages", `${BASE_NAME}-frontend`);
      // Make the plugin actually render the shared editor (scaffold default
      // doesn't) so install exercises the shared-Monaco path end-to-end.
      injectCodeEditor({ frontendDir, pascalName: PASCAL_NAME });
      await addSecretStrategy({
        backendDir,
        commonName: `@${PACKAGE_SCOPE}/${BASE_NAME}-common`,
        resolveVersion: (packageName) =>
          resolveVersion({ packageName, workspaceRange: "workspace:*" }),
      });
      const installEnv = {
        NPM_CONFIG_USERCONFIG: npmrcPath,
        BUN_CONFIG_REGISTRY: registryUrl,
        BUN_INSTALL_CACHE_DIR: cacheDir,
      };
      const install = run({ command: "bun", args: ["install", "--ignore-scripts"], cwd: workspaceDir, env: installEnv });
      expect(install.status, install.stderr).toBe(0);
      const inBackend = (args: string[]) => {
        const result = run({ command: "bun", args, cwd: backendDir, env: installEnv });
        expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      };
      /** Pack the workspace as it is now, as one version. */
      const packVersion = (version: string): void => {
        setVersion({ workspaceDir, version });
        const distDir = path.join(backendDir, "dist");
        fs.rmSync(distDir, { recursive: true, force: true });
        inBackend(["run", "generate"]);
        inBackend(["run", "pack", "--", "--bundle"]);
        const file = fs.readdirSync(distDir).find((name) => name.endsWith("-bundle.tgz"));
        expect(file, "expected a *-bundle.tgz").toBeDefined();
        const kept = path.join(tmpRoot, `widget-${version}.tgz`);
        fs.copyFileSync(path.join(distDir, file!), kept);
        tarballs.set(version, kept);
      };
      packVersion("0.0.1");
      // Build-time proof of Option B: the plugin imports CodeEditor yet its
      // frontend build must NOT bundle Monaco (it shares the host's), and it
      // MUST reference the shared `@checkstack/ui/code-editor` module.
      const bundledMonaco = findBundledMonaco({ frontendDir });
      expect(
        bundledMonaco,
        `plugin frontend bundled Monaco instead of sharing it: ${bundledMonaco.join(", ")}`,
      ).toEqual([]);
      expect(
        distReferencesSharedEditor({ frontendDir }),
        "frontend build does not reference the shared @checkstack/ui/code-editor",
      ).toBe(true);

      // The same package without its siblings, to claim ids with.
      inBackend(["run", "pack"]);
      const single = fs
        .readdirSync(path.join(backendDir, "dist"))
        .find((name) => name.endsWith(".tgz") && !name.endsWith("-bundle.tgz"));
      expect(single, "expected a single-package tarball").toBeDefined();
      for (const [key, name, pluginId] of [
        ["built-in", "@acme/healthcheck", "healthcheck"],
        ["installed", "@other/widget-backend", PLUGIN_ID],
      ] as const) {
        tarballs.set(
          key,
          await repackAs({
            tarball: path.join(backendDir, "dist", single!),
            name,
            pluginId,
            workDir: tmpRoot,
          }),
        );
      }
      addPriorityColumn({ backendDir });
      packVersion("0.0.2");
      breakInit({ backendDir });
      packVersion("0.0.3");

      await startInstance({ keepDatabase: false });
    }, 1_800_000);

    /** Boot the real instance, its plugin install pointed at Verdaccio. */
    async function startInstance({ keepDatabase }: { keepDatabase: boolean }): Promise<void> {
      instanceLog = "";
      instance = spawn(
        "bun",
        ["--env-file", path.join(monorepoRoot, ".env"), path.join("core", "e2e", "scripts", "start-e2e-server.ts")],
        {
          cwd: monorepoRoot,
          env: {
            ...process.env,
            PORT: String(INSTANCE_PORT),
            CHECKSTACK_E2E_DB_NAME: E2E_DB_NAME,
            CHECKSTACK_E2E_KEEP_DB: keepDatabase ? "1" : "",
            CHECKSTACK_RUNTIME_PLUGINS_DIR: runtimeDir,
            BUN_CONFIG_REGISTRY: registryUrl,
            NPM_CONFIG_USERCONFIG: npmrcPath,
            // Use the SAME throwaway cache as the scaffold install. Without
            // this the instance's plugin co-install (`bun install <tgz>`) uses
            // the global bun cache, which can hold a stale same-version
            // `@checkstackit/widget-*@0.0.1` from a previous run and skip
            // re-extracting the freshly-built bundle (missing its new dist).
            BUN_INSTALL_CACHE_DIR: cacheDir,
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      instance.stdout?.on("data", (c: Buffer) => (instanceLog += c.toString()));
      instance.stderr?.on("data", (c: Buffer) => (instanceLog += c.toString()));

      const ready = await poll({
        timeoutMs: 280_000,
        fn: async () => {
          if (instance?.exitCode != null) {
            throw new Error(`instance exited early (${instance.exitCode}):\n${instanceLog}`);
          }
          try {
            const res = await fetch(`${INSTANCE_URL}/.checkstack/ready`);
            const body = (await res.json()) as { ready?: boolean };
            return body.ready === true ? true : undefined;
          } catch {
            return undefined;
          }
        },
      });
      expect(ready, `instance never became ready.\n${instanceLog}`).toBe(true);
    }

    async function stopInstance(): Promise<void> {
      if (!instance || instance.exitCode != null) return;
      const exited = new Promise((resolve) => instance?.once("exit", resolve));
      instance.kill("SIGTERM");
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 20_000))]);
      if (instance.exitCode == null) instance.kill("SIGKILL");
    }

    /** What a new container is: the same database, and none of the plugins on disk. */
    async function restart(): Promise<void> {
      await stopInstance();
      fs.rmSync(runtimeDir, { recursive: true, force: true });
      await startInstance({ keepDatabase: true });
    }

    afterAll(async () => {
      await browser?.close();
      await stopInstance();
      await ownedRegistry?.stop();
      if (tmpRoot && !process.env.CHECKSTACK_E2E_KEEP) {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      } else if (tmpRoot) {
        console.log(`[e2e] kept workspace: ${tmpRoot}`);
      }
    });

    /** Upload a packed version in the install wizard, up to its preview. */
    async function uploadInUi(key: string): Promise<void> {
      await page.goto("/settings/plugins/install");
      await expect(page.getByRole("heading", { name: "Install plugin" })).toBeVisible();
      await page.getByRole("tab", { name: "File upload" }).click();
      await page.locator("#source-upload-file").setInputFiles(tarballs.get(key)!);
      await page.getByRole("button", { name: /Upload and preview/i }).click();
    }

    /** Type the plugin's name into the confirmation and press its button. */
    async function confirmInUi(button: string): Promise<void> {
      const confirmInput = page.getByRole("textbox").last();
      await expect(confirmInput).toBeVisible({ timeout: 30_000 });
      await confirmInput.fill(TITLE);
      await page.getByRole("button", { name: button, exact: true }).click();
    }

    interface Answer<T> {
      status: number;
      data: T;
      message: string;
    }

    /** Call a procedure as the signed-in admin (the browser's session). */
    async function call<T>(procedure: string, input?: unknown): Promise<Answer<T>> {
      const response = await page.request.post(`${INSTANCE_URL}/api/${procedure}`, {
        data: input === undefined ? {} : { json: input },
      });
      const body = (await response.json().catch(() => ({}))) as { json?: T & { message?: string } };
      return {
        status: response.status(),
        data: body.json as T,
        message: body.json?.message ?? "",
      };
    }

    const listItems = () =>
      call<Array<{ name: string; priority?: string }>>(`${PLUGIN_ID}/listItems`, {});

    async function sql<T>(query: string): Promise<T[]> {
      const url = new URL(process.env.DATABASE_URL!);
      url.pathname = `/${E2E_DB_NAME}`;
      const client = new SQL(url.toString(), { max: 1 });
      try {
        return [...((await client.unsafe(query)) as T[])];
      } finally {
        await client.end();
      }
    }
    const pluginSchemas = async () =>
      (
        await sql<{ name: string }>(
          "SELECT schema_name AS name FROM information_schema.schemata WHERE schema_name IN ('plugin_widget', 'plugin_healthcheck') ORDER BY 1",
        )
      ).map((row) => row.name);

    it("installs the packaged plugin via the UI; frontend + backend + core plugins load", async () => {
      browser = await chromium.launch();
      page = await browser.newPage({ baseURL: INSTANCE_URL });
      if (process.env.CHECKSTACK_E2E_KEEP) {
        page.on("console", (m) => {
          if (
            m.type() === "error" ||
            m.type() === "warning" ||
            /plugin|editor|share|federation|remote/i.test(m.text())
          ) {
            console.log(`[browser:${m.type()}] ${m.text()}`);
          }
        });
        page.on("pageerror", (e) => console.log(`[browser:pageerror] ${e.message}`));
        page.on("requestfailed", (r) =>
          console.log(`[browser:reqfail] ${r.url()} ${r.failure()?.errorText}`),
        );
      }

      // --- Onboard the first admin (fresh DB → onboarding) ---
      await page.goto("/");
      await page.waitForURL(/\/auth\/onboarding$/, { timeout: 30_000 });
      await page.locator("#name").fill(ADMIN.name);
      await page.locator("#email").fill(ADMIN.email);
      await page.locator("#password").fill(ADMIN.password);
      await page.locator("#confirmPassword").fill(ADMIN.password);
      await page.getByRole("button", { name: "Complete setup" }).click();
      await page.waitForURL((url) => url.pathname === "/", { timeout: 30_000 });
      await expect(page.getByRole("button", { name: ADMIN.name })).toBeVisible({ timeout: 15_000 });

      // --- Install the bundle via the Plugin Manager UI ---
      await uploadInUi("0.0.1");
      await expect(page.getByRole("heading", { name: `Install ${TITLE}?` })).toBeVisible({ timeout: 30_000 });
      await confirmInUi("Install plugin");
      await expect(page.getByText(`${TITLE} 0.0.1 installed.`)).toBeVisible({ timeout: 180_000 });
      // On success the page navigates to the installed list, the Plugins
      // settings page (`/settings/plugins`).
      await page.waitForURL(/\/settings\/plugins\/?$/, { timeout: 30_000 });
      // The list names a plugin by its readable title (a plugin that declares
      // none gets a sentence-case name from its id: "widget" -> "Widget"); the
      // package name sits behind the row's collapsed "Packages" disclosure.
      const pluginRow = page.getByRole("row").filter({ has: page.getByRole("cell", { name: TITLE, exact: true }) });
      await expect(pluginRow).toBeVisible({ timeout: 15_000 });
      await pluginRow.getByRole("button", { name: /Packages/ }).click();
      await expect(page.getByText(PRIMARY).first()).toBeVisible({ timeout: 15_000 });

      // --- (backend) the plugin's API responds ---
      // `listItems` is access-gated (widgetAccess.read), so call it through the
      // authenticated browser context (page.request shares the session cookie),
      // not a bare node fetch. Poll because the install broadcast loads the
      // backend module asynchronously after the install RPC returns.
      const apiOk = await poll({
        timeoutMs: 60_000,
        fn: async () => {
          const res = await page.request.post(
            `${INSTANCE_URL}/api/${PLUGIN_ID}/listItems`,
            { data: { json: {} } },
          );
          return res.status() === 200 ? true : undefined;
        },
      });
      expect(apiOk, `plugin backend API never returned 200.\n${instanceLog}`).toBe(true);

      // --- (frontend) the plugin's landing card + route + page render ---
      // The scaffold places its page under Explore, so the Explore landing
      // shows its card after a runtime install, like a build-time plugin's.
      await page.goto("/explore");
      const widgetEntry = page
        .getByRole("main")
        .getByRole("link", { name: "Widget", exact: true });
      await expect(widgetEntry).toBeVisible({ timeout: 30_000 });
      await widgetEntry.click();
      await expect(page).toHaveURL(/\/widget/, { timeout: 15_000 });
      // A direct visit resolves the runtime-registered route too.
      await page.goto(`/${PLUGIN_ID}`);
      await expect(page).toHaveURL(/\/widget/, { timeout: 15_000 });
      // The plugin's page rendered (not a 404/error boundary).
      await expect(page.getByText(/not found|something went wrong/i)).toHaveCount(0);
      if (process.env.CHECKSTACK_E2E_KEEP) {
        await page
          .waitForSelector('[data-testid="plugin-code-editor"]', { timeout: 8_000 })
          .catch(() => undefined);
        const html = await page.content();
        const dump = path.join(tmpRoot, "widget-page.html");
        fs.writeFileSync(dump, html);
        await page.screenshot({ path: path.join(tmpRoot, "widget-page.png"), fullPage: true });
        const main = await page.locator("main, #root").first().innerText().catch(() => "<no text>");
        console.log(`[e2e] widget page URL: ${page.url()}`);
        console.log(`[e2e] widget page dumped: ${dump} (${html.length} bytes)`);
        console.log(`[e2e] widget main text (first 600):\n${main.slice(0, 600)}`);
        console.log(`[e2e] testid count: ${await page.getByTestId("plugin-code-editor").count()}`);
        console.log(`[e2e] .monaco-editor count: ${await page.locator(".monaco-editor").count()}`);
      }
      // The shared editor (provided by the HOST, never bundled into the plugin)
      // mounts inside the plugin's page - runtime proof of Option B.
      await expect(page.getByTestId("plugin-code-editor")).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.locator(".monaco-editor").first()).toBeVisible({
        timeout: 30_000,
      });

      // --- (core plugins co-load) a core plugin still works, frontend + backend ---
      const catalogRes = await page.request.post(
        `${INSTANCE_URL}/api/catalog/getEntities`,
        { data: { json: {} } },
      );
      expect(catalogRes.status(), `catalog API status ${catalogRes.status()}`).toBe(200);
      // Core nav entries are still present (the external plugin didn't break the shell).
      await expect(page.getByRole("link", { name: "Systems", exact: true })).toBeVisible();
    }, 300_000);

    it("keeps a secret field of the plugin encrypted, also after a restart", async () => {
      expect((await call(`${PLUGIN_ID}/createItem`, { name: "kept" })).status).toBe(200);
      for (const round of ["installed", "restarted"]) {
        if (round === "restarted") await restart();
        const created = await call<{ id: string }>("healthcheck/createConfiguration", {
          name: `Feed ${round}`,
          strategyId: `${PLUGIN_ID}.feed`,
          config: { url: "https://feeds.invalid", token: SECRET, timeout: 5000 },
          intervalSeconds: 3600,
        });
        expect(created.status, created.message).toBe(200);
        expect(JSON.stringify(created.data)).not.toContain(SECRET);
        const read = await call("healthcheck/getConfigurations");
        expect(read.status).toBe(200);
        expect(JSON.stringify(read.data)).toContain("feeds.invalid");
        expect(JSON.stringify(read.data)).not.toContain(SECRET);
        const rows = await sql('SELECT config FROM "plugin_healthcheck"."health_check_configurations"');
        expect(JSON.stringify(rows)).toContain("feeds.invalid");
        expect(JSON.stringify(rows)).not.toContain(SECRET);
      }
    }, 900_000);

    it("upgrades in place with a migration, and keeps the data", async () => {
      await uploadInUi("0.0.2");
      await expect(page.getByRole("heading", { name: `Upgrade ${TITLE}?` })).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText(/^Version 0\.0\.2 replaces 0\.0\.1\. No restart is needed/)).toBeVisible();
      await confirmInUi("Upgrade plugin");
      await expect(page.getByText(`${TITLE} upgraded to 0.0.2.`)).toBeVisible({ timeout: 180_000 });
      const migrated = [expect.objectContaining({ name: "kept" })];
      expect((await listItems()).data).toEqual(migrated);
      expect(await sql('SELECT name, priority FROM "plugin_widget"."items"')).toEqual([
        { name: "kept", priority: "migrated" },
      ]);
      await restart();
      expect((await listItems()).data).toEqual(migrated);
    }, 900_000);

    it("keeps the old version running when the new one does not start", async () => {
      await uploadInUi("0.0.3");
      await confirmInUi("Upgrade plugin");
      await expect(page.getByText(`${TITLE} could not be installed`)).toBeVisible({
        timeout: 180_000,
      });
      // What the server reported is behind "Details".
      await expect(page.getByText(/this version is broken/)).toHaveCount(0);
      await page.getByRole("button", { name: "Details" }).last().click();
      await expect(page.getByText(/this version is broken/).first()).toBeVisible();
      expect((await listItems()).status).toBe(200);
      await page.goto("/settings/plugins");
      await expect(page.getByRole("row").filter({ has: page.getByRole("cell", { name: TITLE, exact: true }) })).toContainText(/v0\.0\.2/);
      await restart();
      expect((await listItems()).status).toBe(200);
    }, 900_000);

    it("refuses the id of a built-in and of an installed plugin", async () => {
      for (const [key, owner] of [
        ["built-in", "belongs to a plugin that is part of Checkstack"],
        ["installed", `is already used by ${TITLE}`],
      ] as const) {
        await uploadInUi(key);
        await expect(page.getByText(new RegExp(owner))).toBeVisible({ timeout: 30_000 });
        await expect(page.getByText(/ cannot be installed$/)).toBeVisible();
        // Nothing to confirm: the install could only fail.
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
      expect((await call("healthcheck/getStrategies")).status).toBe(200);
      expect((await listItems()).status).toBe(200);
    }, 120_000);

    /** Uninstall in the UI, deleting the database tables when asked to. */
    async function uninstallInUi({ deleteData }: { deleteData: boolean }): Promise<void> {
      await page.goto("/settings/plugins");
      await page.getByRole("button", { name: "Uninstall Widget" }).first().click();
      if (deleteData) {
        await page.getByRole("checkbox", { name: /Delete the plugin.s database tables/ }).click();
      }
      await confirmInUi("Uninstall plugin");
      await expect(page.getByText(`${TITLE} uninstalled.`)).toBeVisible({ timeout: 60_000 });
      expect((await listItems()).status).toBe(404);
    }

    async function installWithApi(version: string): Promise<void> {
      const upload = await page.request.post(`${INSTANCE_URL}/api/pluginmanager/upload-tarball`, {
        multipart: {
          file: {
            name: "widget.tgz",
            mimeType: "application/gzip",
            buffer: fs.readFileSync(tarballs.get(version)!),
          },
        },
      });
      const { artifactId } = (await upload.json()) as { artifactId: string };
      const installed = await call("pluginmanager/install", {
        source: { type: "tarball", artifactId },
        confirm: PRIMARY,
      });
      expect(installed.status, installed.message).toBe(200);
    }

    it("keeps the data over an uninstall, and finds it again after a reinstall", async () => {
      await uninstallInUi({ deleteData: false });
      expect(await pluginSchemas()).toEqual(["plugin_healthcheck", "plugin_widget"]);
      await restart();
      expect((await listItems()).status).toBe(404);

      await installWithApi("0.0.2");
      expect((await listItems()).data).toHaveLength(1);
      await restart();
      expect((await listItems()).data).toHaveLength(1);
    }, 900_000);

    it("deletes only the plugin's own data when asked to", async () => {
      await uninstallInUi({ deleteData: true });
      expect(await pluginSchemas()).toEqual(["plugin_healthcheck"]);
      await restart();
      expect((await call("healthcheck/getConfigurations")).status).toBe(200);
      await installWithApi("0.0.1");
      expect((await listItems()).data).toEqual([]);
    }, 900_000);
  },
);
