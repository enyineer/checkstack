import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import {
  containsCopy,
  copyExists,
  derivedResourceCopy,
  dynamicCopyPatterns,
  extractExpectedCopy,
  looksForCopyInBrowser,
  normalizeCopy,
  stripComments,
} from "./e2e-copy-exists.logic";

/**
 * Guard: every piece of copy an e2e spec looks for (`getByText("..."`,
 * `getByRole(..., { name: "..." })`, `getByLabel`, `getByPlaceholder`,
 * `toContainText`, ...) must still exist in the product source. A copy pass
 * that rewords a label otherwise breaks the browser lane silently: unit tests
 * stay green and only the slow e2e job fails, hours later.
 *
 * A regex is checked by its fixed text, a text built from a value (`Upgrade
 * ${name}?`) by the parts around the value, and a button name handed to a
 * helper (`confirmInUi("Uninstall plugin")`) where the helper is called. When a
 * spec looks for text that is DATA (a name the spec itself seeds or types, text served by
 * a fixture server), add it to `USER_DATA` with the reason; do not add copy
 * that the product renders - update the spec instead.
 */
const ROOT = join(import.meta.dir, "..");

/**
 * Every file that drives a browser and looks for text in it, wherever it lives:
 * the Playwright project, integration tests, the screenshot scripts, and the
 * browser tests the scaffolder writes. Found by what they do, not by a list, so
 * a new one is covered from its first day.
 */
const SPEC_CANDIDATES = [
  "core/**/*.{ts,tsx,mjs}",
  "plugins/**/*.{ts,tsx,mjs}",
  "scripts/**/*.{ts,mjs}",
  "core/scripts/src/templates/**/*.ts.hbs",
];
/** Tests ABOUT browser tests: what they look for is an example. */
const ABOUT_SPECS = /^scripts\/|^plugins\/healthcheck-browser-/;
/** These look at a plugin the scaffolder wrote, so the templates are product copy too. */
const LOOKS_AT_SCAFFOLD = /^core\/(create-checkstack-plugin|scripts\/src\/templates)\//;
const SOURCE_GLOBS = [
  "core/**/src/**/*.{ts,tsx}",
  "plugins/**/src/**/*.{ts,tsx}",
  "docs/src/content/docs/**/*.{md,mdx}",
];
const TEMPLATE_GLOBS = ["core/scripts/src/templates/**/src/**/*.{ts,tsx}.hbs"];

/**
 * Text a spec looks for that is NOT a literal in the product source. Every entry
 * says why; copy the product renders as a literal never belongs here (update
 * the spec instead).
 *
 * - `data`: text the spec seeds, types, or a fixture server serves.
 * - `runtime`: product copy assembled at runtime from a value (a count with its
 *   plural, a name inside an aria-label, a ternary), so no source literal holds
 *   the whole string. The spec itself fails in the browser lane if it drifts.
 */
const USER_DATA: ReadonlyArray<{
  file: string;
  text: string;
  kind: "data" | "runtime";
  why: string;
}> = [
  { file: "core/e2e/tests/backstage-setup.spec.ts", text: "Backstage group payments", kind: "runtime", why: "the name of the group in the stub Backstage catalog, after the fixed words" },
  { file: "core/e2e/tests/backstage-setup.spec.ts", text: "0 matched", kind: "runtime", why: "the count of matched people, before the fixed word" },
  { file: "core/e2e/tests/backstage-setup.spec.ts", text: "ledger-api", kind: "data", why: "entity name in the stub Backstage catalog the spec serves" },
  { file: "core/e2e/tests/navigation.spec.ts", text: "Expand Monitors", kind: "runtime", why: "Sidebar aria-label picks Expand or Collapse with a ternary, then the group label" },
  { file: "core/e2e/tests/healthcheck-old-pattern-run.spec.ts", text: "Player <*> was kicked from the game", kind: "data", why: "pattern of the log check the spec seeds" },
  { file: "core/e2e/tests/status-page-owner-renderers.spec.ts", text: "/% uptime$/", kind: "runtime", why: "the share is computed, the word follows it" },
  { file: "core/e2e/tests/profile.spec.ts", text: "Edit Email and password", kind: "runtime", why: "aria-label is 'Edit' plus the sign-in method's display name" },
  { file: "core/e2e/tests/healthcheck-run-history-state.spec.ts", text: "Page 2", kind: "runtime", why: "Pagination aria-label is `Page ${n}`" },
  { file: "core/e2e/tests/status-page-owner-renderers.spec.ts", text: "Customers see errors.", kind: "data", why: "incident description the spec creates" },
  { file: "core/e2e/tests/status-page-owner-renderers.spec.ts", text: "Rolling restart.", kind: "data", why: "maintenance description the spec creates" },
  { file: "core/e2e/tests/storage.spec.ts", text: "PostgreSQL stores small files only", kind: "runtime", why: "storage.logic puts the name of the storage option in front" },
  { file: "core/e2e/tests/storage.spec.ts", text: "Where new small files go", kind: "runtime", why: "ClassCard puts small or large into 'Where new ... files go'" },
  { file: "core/e2e/tests/storage.spec.ts", text: "Where new large files go", kind: "runtime", why: "ClassCard puts small or large into 'Where new ... files go'" },
  { file: "core/e2e/tests/pluginmanager.spec.ts", text: "Tag (required)", kind: "runtime", why: "field label plus the shared required marker" },
  { file: "core/e2e/tests/http-flow-editor.spec.ts", text: "GET /api/me", kind: "data", why: "method and path of the request the spec itself configured" },
  { file: "core/e2e/tests/notification-channels.spec.ts", text: "Set up Backstage", kind: "runtime", why: "link label is 'Set up' plus the channel strategy name" },
  { file: "core/e2e/tests/rlac-automation-team.spec.ts", text: "Interval seconds", kind: "runtime", why: "trigger field label humanized from the schema key intervalSeconds" },
  { file: "core/e2e/tests/automation.spec.ts", text: "Interval seconds", kind: "runtime", why: "trigger field label humanized from the schema key intervalSeconds" },
  { file: "core/e2e/tests/voice-flow-editor.spec.ts", text: "Key 2", kind: "runtime", why: "builtin editor aria-label is `Key ${key}`" },
  { file: "core/e2e/tests/voice-flow-editor.spec.ts", text: "New: Say", kind: "runtime", why: "destination picker option is 'New: ' plus the node type label" },
  { file: "core/e2e/tests/voice-flow-editor.spec.ts", text: "\"Press 9\" of Ask for a key has no next step", kind: "runtime", why: "validate-flow message built from the names of the output and the step" },
  { file: "core/e2e/tests/voice-flow-editor.spec.ts", text: "\"Then\" of Say has no next step", kind: "runtime", why: "validate-flow message built from the names of the output and the step" },
  { file: "core/e2e/tests/voice-builder.spec.ts", text: "\"Press 2\" of Ask for a key has no next step", kind: "runtime", why: "validate-flow message built from the names of the output and the step" },
  { file: "core/e2e/tests/voice-builder.spec.ts", text: "\"Press 9\" of Ask for a key has no next step", kind: "runtime", why: "validate-flow message built from the names of the output and the step" },
  { file: "core/e2e/tests/voice-speech.spec.ts", text: "Checkout API failing (critical, open)", kind: "runtime", why: "sample problem line built from title, severity and status" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "E2E Corporate Root CA", kind: "data", why: "subject of the certificate the spec generates and pastes" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "Found 1 certificate", kind: "runtime", why: "countLabel pluralizes 'certificate' from the count" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "Reachable (200", kind: "runtime", why: "ProbeList renders 'Reachable (' plus the probe status code" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "/^Voice Heart \\(female\\), American English/", kind: "runtime", why: "speechFileTitle puts the voice and its language together" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "Try 2", kind: "runtime", why: "attempt label is 'Try ' plus the attempt number" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "1 CPU core, 16 MB RAM", kind: "runtime", why: "SpeechLibrarySection builds the requirement line from the fixture engine's numbers" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "fixture: MIT (free to use)", kind: "runtime", why: "the library lists '<engine>: <license> (free to use)' from the fixture entry's license data" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "2 CPU cores (4 recommended), 1.2 GB RAM on each server that speaks", kind: "runtime", why: "SpeechLibrarySection builds the requirement line from the entry's numbers" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "zorb if eye", kind: "data", why: "respelling the spec types into the pronunciation form" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "zorb ih fy", kind: "data", why: "respelling the spec types into the pronunciation form" },
  { file: "core/e2e/tests/count-plurals.spec.ts", text: "1 run", kind: "runtime", why: "the spec checks the pluralized count the product builds" },
  { file: "core/e2e/tests/count-plurals.spec.ts", text: "1 selected", kind: "runtime", why: "the spec checks the pluralized count the product builds" },
  { file: "core/create-checkstack-plugin/src/external-plugin-install.e2e.it.test.ts", text: "{} 0.0.1 installed.", kind: "runtime", why: "installOutcome puts the name, the version and the verb together" },
  { file: "core/create-checkstack-plugin/src/external-plugin-install.e2e.it.test.ts", text: "/^Version 0\\.0\\.2 replaces 0\\.0\\.1\\. No restart is needed/", kind: "runtime", why: "installEffect puts both versions into the sentence" },
  { file: "core/create-checkstack-plugin/src/external-plugin-install.e2e.it.test.ts", text: "Uninstall Widget", kind: "runtime", why: "a row action is named by its kind and the name of the row" },
  { file: "core/e2e/manual/backstage-embed.spec.ts", text: "Content navigation", kind: "data", why: "label of Backstage's own navigation, not of the product" },
  { file: "core/e2e/manual/backstage-embed.spec.ts", text: "/Widget layout contract matches/i", kind: "data", why: "text of the Backstage plugin's setup checker, which lives in its own repository" },
  { file: "core/e2e/upgrade/browser.ts", text: "Checkout HTTP", kind: "data", why: "name of a health check the upgrade fixture seeds" },
  { file: "core/e2e/tests/backstage-setup.spec.ts", text: "/New.*Ledger API/", kind: "runtime", why: "a row's name joins its cells" },
  { file: "core/e2e/tests/backstage-setup.spec.ts", text: "/1 unchanged/", kind: "runtime", why: "import preview line built from counts" },
  { file: "core/e2e/manual/backstage-embed.spec.ts", text: "/Claimed by annotation/", kind: "runtime", why: "a tab of the Backstage plugin, which lives in its own repository" },
  { file: "core/e2e/tests/rlac-automation-team.spec.ts", text: "/Edit Interval/", kind: "runtime", why: "the step panel is named 'Edit ' plus the trigger's label" },
  { file: "core/e2e/tests/automation.spec.ts", text: "/Edit Interval/", kind: "runtime", why: "the step panel is named 'Edit ' plus the trigger's label" },
  { file: "core/e2e/tests/automation.spec.ts", text: "/Edit Delay/", kind: "runtime", why: "the step panel is named 'Edit ' plus the action's label" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "/^Install Fixture TTS \\(GPL\\)$/", kind: "runtime", why: "the button is 'Install ' plus the fixture entry's name" },
  { file: "core/e2e/tests/voice-flow-editor.spec.ts", text: "/\"Press 9\" of Ask for a key has no next step/", kind: "runtime", why: "validate-flow message built from the names of the output and the step" },
  { file: "core/e2e/tests/slo.spec.ts", text: "/about 43 minutes of downtime allowed/", kind: "runtime", why: "sloEditor.logic computes the minutes from the target" },
  { file: "core/e2e/tests/slo.spec.ts", text: "{}, 99.9% over 30 days", kind: "runtime", why: "an SLO is named by its system, target and window" },
  { file: "core/e2e/tests/slo.spec.ts", text: "{}, 99.9% over 7 days", kind: "runtime", why: "an SLO is named by its system, target and window" },
  { file: "core/e2e/tests/oncall-final.spec.ts", text: "/Phone call failed/", kind: "runtime", why: "delivery line is the channel plus its outcome" },
  { file: "core/e2e/tests/gitops.empty.spec.ts", text: "/Copy Minimal System example/i", kind: "runtime", why: "copy button is named by the example's title and the kind" },
  { file: "core/e2e/tests/backstage-embed.spec.ts", text: "reject-{}", kind: "data", why: "entity name the spec creates" },
  { file: "core/e2e/tests/home.problem-wording.spec.ts", text: "affects Home wording {}", kind: "data", why: "the sentence ends with the name of the system the spec creates" },
  { file: "core/e2e/tests/oncall-goalert.spec.ts", text: "E2E rota {}", kind: "data", why: "name of the rota the spec creates" },
  { file: "core/e2e/tests/oncall-paging.spec.ts", text: "/^Step 1 of 1/", kind: "runtime", why: "the escalation step is counted from the policy" },
  { file: "core/e2e/tests/oncall-phone.spec.ts", text: "/^Step 1 of 2/", kind: "runtime", why: "the escalation step is counted from the policy" },
  { file: "core/e2e/tests/oncall-paging.spec.ts", text: "Manual page {}", kind: "data", why: "reason the spec types into the page" },
  { file: "core/e2e/browser-editor-image.e2e.it.test.ts", text: "test_app_password", kind: "data", why: "name of the secret the test creates" },
];

function isSpecOrFixtureSource(file: string): boolean {
  return /(\.test\.tsx?|\.spec\.tsx?|\/stories\/|\.stories\.tsx?|\/node_modules\/|\/dist\/|\/generated\/)/.test(
    file,
  );
}

/**
 * Files of the repository, new ones included. Git-ignored files (docs copied
 * from another repository, build output) exist on one machine and not on
 * another, so a text found only there would pass locally and fail in CI.
 */
const REPOSITORY_FILES: ReadonlySet<string> = (() => {
  const listed = Bun.spawnSync(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: ROOT,
  });
  if (listed.exitCode !== 0) throw new Error(`git ls-files failed: ${listed.stderr.toString()}`);
  return new Set(listed.stdout.toString().split("\0").filter(Boolean));
})();

async function filesOf({ globs }: { globs: readonly string[] }): Promise<string[]> {
  const files: string[] = [];
  for (const pattern of globs) {
    for await (const file of new Glob(pattern).scan({ cwd: ROOT })) {
      if (REPOSITORY_FILES.has(file)) files.push(file);
    }
  }
  return files;
}

async function browserSpecs(): Promise<string[]> {
  return (await filesOf({ globs: SPEC_CANDIDATES }))
    .filter((file) => !/node_modules|\/dist\/|\/generated\//.test(file) && !ABOUT_SPECS.test(file))
    .filter((file) => looksForCopyInBrowser({ source: readFileSync(join(ROOT, file), "utf8") }));
}

/** All text the files of `globs` can put on the screen. */
async function copyIn({
  globs,
}: {
  globs: readonly string[];
}): Promise<{ haystack: string; patterns: RegExp[] }> {
  const raw = (await filesOf({ globs }))
    .filter((file) => !isSpecOrFixtureSource(`/${file}`))
    .map((file) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      return /\.mdx?$/.test(file) ? source : stripComments({ source });
    });
  return {
    haystack: [
      ...raw.map((text) => normalizeCopy({ text })),
      ...raw.flatMap((source) => derivedResourceCopy({ source })),
    ].join("\n"),
    patterns: raw.flatMap((source) => dynamicCopyPatterns({ source })),
  };
}

describe("extractExpectedCopy", () => {
  test("reads text locators and role names, skipping regexes and fragments", () => {
    const source = [
      'await expect(page.getByText("No teams found.")).toBeVisible();',
      "page.getByRole('button', { name: 'New secret', exact: true });",
      "page.getByText(/ab?c/i); page.getByText(`row ${id}`);",
      'page.getByLabel("A" + suffix); page.getByPlaceholder("Filter by name");',
    ].join("\n");
    expect(extractExpectedCopy({ source }).map((c) => c.text)).toEqual([
      "No teams found.",
      "New secret",
      "row {}",
      "Filter by name",
    ]);
  });

  test("follows a helper's parameter and a loop to the texts they stand for", () => {
    const source = `
      const NAME = "Data of the spec";
      async function press(verb: string) { await page.getByRole("button", { name: verb, exact: true }).click(); }
      await press("Uninstall");
      for (const tab of ["Runs", "Settings"] as const) await page.getByRole("tab", { name: tab }).click();
      await page.getByRole("button", { name: NAME }).click();
      await expect(page.getByText("Gone")).not.toBeVisible();
    `;
    expect(extractExpectedCopy({ source })).toEqual([
      { text: "Uninstall", line: 4, wholeButton: true },
      { text: "Runs", line: 5 },
      { text: "Settings", line: 5 },
    ]);
  });

  test("reads the fixed text of each alternative of a regex", () => {
    const [copy] = extractExpectedCopy({
      source: String.raw`page.getByText(/^Uninstalled \d+ packages?\.$|Nothing to remove (yet|now)/)`,
    });
    expect(copy?.alternatives).toEqual(["Uninstalled", "Nothing to remove"]);
  });
});

describe("copyExists", () => {
  const { haystack, patterns } = (() => {
    const source = `
      confirm.confirmAction({ action: "uninstall", type: "plugin", name });
      const effect = \`Version \${to} replaces \${from}.\`;
      <Text>Upgrade the plugin</Text>
    `;
    return {
      haystack: [normalizeCopy({ text: source }), ...derivedResourceCopy({ source })].join("\n"),
      patterns: dynamicCopyPatterns({ source }),
    };
  })();
  const exists = (spec: string): boolean =>
    extractExpectedCopy({ source: spec }).every((copy) => copyExists({ copy, haystack, patterns }));

  test("finds the outdated texts of the plugin install test", () => {
    // The two that failed on GitHub only, after the dialogs were reworded.
    expect(exists("page.getByText(`Upgrade ${PRIMARY} from 0.0.1 to 0.0.2`)")).toBe(false);
    expect(exists('page.getByRole("button", { name: "Uninstall", exact: true })')).toBe(false);
    expect(exists('page.getByText("Version 0.0.2 replaces 0.0.1.")')).toBe(true);
    expect(exists('page.getByRole("button", { name: "Uninstall plugin", exact: true })')).toBe(true);
    expect(exists("page.getByText(`Uninstall ${PRIMARY}?`)")).toBe(true);
  });

  test("resolves escapes and matches across wrapped JSX whitespace", () => {
    const [copy] = extractExpectedCopy({ source: 'page.getByText("It\\u2019s here")' });
    expect(copy?.text).toBe("It\u2019s here");
    expect(
      containsCopy({ haystack: normalizeCopy({ text: "Pick what\n   to check" }), needle: "Pick what to check" }),
    ).toBe(true);
  });
});

describe("e2e copy exists in the product", () => {
  test("finds every browser test, also outside core/e2e", async () => {
    const files = await browserSpecs();
    for (const file of [
      "core/e2e/tests/navigation.spec.ts",
      "core/e2e/browser-editor-image.e2e.it.test.ts",
      "core/create-checkstack-plugin/src/external-plugin-install.e2e.it.test.ts",
      "core/create-checkstack-plugin/src/scaffold-entries.ts",
      "core/scripts/src/templates/frontend/e2e/personas.e2e.ts.hbs",
    ]) {
      expect(files).toContain(file);
    }
  });

  test("every string a browser test looks for is rendered by the source or docs", async () => {
    const product = await copyIn({ globs: SOURCE_GLOBS });
    const templates = await copyIn({ globs: TEMPLATE_GLOBS });

    const stale: string[] = [];
    for (const file of await browserSpecs()) {
      const source = readFileSync(join(ROOT, file), "utf8");
      const places = LOOKS_AT_SCAFFOLD.test(file) ? [product, templates] : [product];
      for (const copy of extractExpectedCopy({ source })) {
        if (USER_DATA.some((entry) => entry.file === file && entry.text === copy.text)) continue;
        if (!places.some((place) => copyExists({ copy, ...place }))) {
          stale.push(`${file}:${copy.line}  ${JSON.stringify(copy.text)}`);
        }
      }
    }
    expect(stale).toEqual([]);
  }, 60_000);

  test("every USER_DATA entry still names a real spec string", async () => {
    const outdated = USER_DATA.filter(({ file, text }) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      return !extractExpectedCopy({ source }).some((copy) => copy.text === text);
    }).map(({ file, text }) => `${file}: ${text}`);
    expect(outdated).toEqual([]);
  });
});
