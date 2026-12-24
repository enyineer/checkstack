import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import {
  containsCopy,
  derivedResourceCopy,
  dynamicCopyPatterns,
  extractExpectedCopy,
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
 * Regex locators are tolerant by design and are not checked. When a spec looks
 * for text that is DATA (a name the spec itself seeds or types, text served by
 * a fixture server), add it to `USER_DATA` with the reason; do not add copy
 * that the product renders - update the spec instead.
 */
const ROOT = join(import.meta.dir, "..");

const SPEC_GLOBS = [
  "core/e2e/tests/**/*.ts",
  // Browser-driven integration tests outside the Playwright project.
  "core/**/*.e2e.it.test.ts",
  "plugins/**/*.e2e.it.test.ts",
];
const SOURCE_GLOBS = [
  "core/**/src/**/*.{ts,tsx}",
  "plugins/**/src/**/*.{ts,tsx}",
  "docs/src/content/docs/**/*.{md,mdx}",
];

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
  { file: "core/e2e/tests/backstage-setup.spec.ts", text: "search-indexer", kind: "data", why: "entity name in the stub Backstage catalog the spec serves" },
  { file: "core/e2e/tests/backstage-setup.spec.ts", text: "1 team, 0 members to add, 0 to remove", kind: "runtime", why: "plan summary built from counts in backstage-common team-sync" },
  { file: "core/e2e/tests/backstage-setup.spec.ts", text: "0 ambiguous keys", kind: "runtime", why: "countLabel pluralizes 'ambiguous key' from the count" },
  { file: "core/e2e/tests/navigation.spec.ts", text: "Expand Monitors", kind: "runtime", why: "Sidebar aria-label picks Expand or Collapse with a ternary, then the group label" },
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
  { file: "core/e2e/tests/voice-flow-editor.spec.ts", text: "\"Press 9\" of \"alert\" is not connected", kind: "runtime", why: "validate-flow message built from the output and node ids" },
  { file: "core/e2e/tests/voice-flow-editor.spec.ts", text: "\"Then\" of \"say\" is not connected", kind: "runtime", why: "validate-flow message built from the output and node ids" },
  { file: "core/e2e/tests/voice-builder.spec.ts", text: "\"Press 2\" of \"alert\" is not connected", kind: "runtime", why: "validate-flow message built from the output and node ids" },
  { file: "core/e2e/tests/voice-builder.spec.ts", text: "\"Press 9\" of \"alert\" is not connected", kind: "runtime", why: "validate-flow message built from the output and node ids" },
  { file: "core/e2e/tests/voice-speech.spec.ts", text: "Checkout API failing (critical, open)", kind: "runtime", why: "sample problem line built from title, severity and status" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "E2E Corporate Root CA", kind: "data", why: "subject of the certificate the spec generates and pastes" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "Found 1 certificate", kind: "runtime", why: "countLabel pluralizes 'certificate' from the count" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "Reachable (200", kind: "runtime", why: "ProbeList renders 'Reachable (' plus the probe status code" },
  { file: "core/e2e/tests/outbound-network.spec.ts", text: "Try 2", kind: "runtime", why: "attempt label is 'Try ' plus the attempt number" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "1 CPU core, 16 MB RAM", kind: "runtime", why: "SpeechLibrarySection builds the requirement line from the fixture engine's numbers" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "fixture: MIT (free to use)", kind: "runtime", why: "the library lists '<engine>: <license> (free to use)' from the fixture entry's license data" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "2 CPU cores (4 recommended), 1.2 GB RAM on each server that speaks", kind: "runtime", why: "SpeechLibrarySection builds the requirement line from the entry's numbers" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "zorb if eye", kind: "data", why: "respelling the spec types into the pronunciation form" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "zorb ih fy", kind: "data", why: "respelling the spec types into the pronunciation form" },
  { file: "core/e2e/tests/count-plurals.spec.ts", text: "1 run", kind: "runtime", why: "the spec checks the pluralized count the product builds" },
  { file: "core/e2e/tests/count-plurals.spec.ts", text: "1 selected", kind: "runtime", why: "the spec checks the pluralized count the product builds" },
  { file: "core/create-checkstack-plugin/src/external-plugin-install.e2e.it.test.ts", text: "Installed 0.0.1.", kind: "runtime", why: "installOutcome puts the verb and the version together" },
  { file: "core/e2e/tests/voice-speech-library.spec.ts", text: "Uninstall speech provider", kind: "runtime", why: "confirmAction names its button by the action and the type" },
  { file: "core/create-checkstack-plugin/src/external-plugin-install.e2e.it.test.ts", text: "Uninstall Widget", kind: "runtime", why: "a row action is named by its kind and the name of the row" },
  { file: "core/e2e/browser-editor-image.e2e.it.test.ts", text: "test_app_password", kind: "data", why: "name of the secret the test creates" },
];

function isSpecOrFixtureSource(file: string): boolean {
  return /(\.test\.tsx?|\.spec\.tsx?|\/stories\/|\.stories\.tsx?|\/node_modules\/|\/dist\/|\/generated\/)/.test(
    file,
  );
}

async function filesOf({ globs }: { globs: readonly string[] }): Promise<string[]> {
  const files: string[] = [];
  for (const pattern of globs) {
    for await (const file of new Glob(pattern).scan({ cwd: ROOT })) {
      files.push(file);
    }
  }
  return files;
}

describe("extractExpectedCopy", () => {
  test("reads text locators and role names, skipping regexes and fragments", () => {
    const source = [
      'await expect(page.getByText("No teams found.")).toBeVisible();',
      "page.getByRole('button', { name: 'New secret', exact: true });",
      "page.getByText(/regex/i); page.getByText(`row ${id}`);",
      'page.getByLabel("A" + suffix); page.getByPlaceholder("Filter by name");',
    ].join("\n");
    expect(extractExpectedCopy({ source }).map((c) => c.text)).toEqual([
      "No teams found.",
      "New secret",
      "Filter by name",
    ]);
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
  test("every string an e2e spec looks for is rendered by the source or docs", async () => {
    const raw = (await filesOf({ globs: SOURCE_GLOBS }))
      .filter((file) => !isSpecOrFixtureSource(`/${file}`))
      .map((file) =>
        file.endsWith(".md") || file.endsWith(".mdx")
          ? readFileSync(join(ROOT, file), "utf8")
          : stripComments({ source: readFileSync(join(ROOT, file), "utf8") }),
      );
    const haystack = [
      ...raw.map((text) => normalizeCopy({ text })),
      ...raw.flatMap((source) => derivedResourceCopy({ source })),
    ].join("\n");
    const patterns = raw.flatMap((source) => dynamicCopyPatterns({ source }));

    const stale: string[] = [];
    for (const file of await filesOf({ globs: SPEC_GLOBS })) {
      const source = readFileSync(join(ROOT, file), "utf8");
      for (const { text, line } of extractExpectedCopy({ source })) {
        if (USER_DATA.some((entry) => entry.file === file && entry.text === text)) continue;
        // A save bar lists a field's problem as a link without its full stop
        // (`withoutFullStop`), so the source holds the text with one.
        const spellings = /^(Enter|Choose) /.test(text) ? [text, `${text}.`] : [text];
        if (!spellings.some((needle) => containsCopy({ haystack, needle, patterns }))) {
          stale.push(`${file}:${line}  ${JSON.stringify(text)}`);
        }
      }
    }
    expect(stale).toEqual([]);
  });

  test("every USER_DATA entry still names a real spec string", async () => {
    for (const { file, text } of USER_DATA) {
      const source = readFileSync(join(ROOT, file), "utf8");
      expect(extractExpectedCopy({ source }).some((c) => c.text === text)).toBe(true);
    }
  });
});
