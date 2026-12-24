/**
 * Guards for how the app says that something is loading or could not be loaded.
 *
 * 1. The raw text of an error never reaches the screen ("Internal Server
 *    Error", "getaddrinfo ENOTFOUND host"). A page renders `QueryErrorState`;
 *    a toast or a line under a form uses `userFacingErrorText`. So no tsx file
 *    uses `extractErrorMessage` or prints `error.message`.
 * 2. A page loads with the skeleton of what it becomes (`QueryBoundary kind`,
 *    `LoadingSkeleton`). `LoadingSpinner` is for buttons and small panels.
 * 3. Every connection test answers through `runConnectionTest` or
 *    `toConnectionTestResult`, which put a system code into words.
 * 4. A failed read is said by `QueryErrorState` (or `SectionCardError` in a
 *    section of Home), never by a "Could not load" line or a "Retry" button of
 *    the page's own.
 */
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { loadsPageWithSpinner, ownLoadErrors, printsRawText, withoutComments } from "./load-errors.logic";

const ROOT = path.resolve(import.meta.dir, "..");

/**
 * The setup screen for a wrong `BASE_URL`: its message is written in
 * `runtime-config.tsx` for the person who installs Checkstack.
 */
const OWN_WORDS = ["core/frontend/src/App.tsx"];

/** Something else than a failed read, or a place where the shared message cannot stand. */
const OWN_MESSAGE: Readonly<Record<string, string>> = {
  "core/ui/src/components/QueryErrorState.tsx": "The shared message itself.",
  "core/ui/src/components/status/FreshnessIndicator.tsx":
    "The mark in the top bar for any failed read of the page; the place that failed has the message.",
  "core/ai-frontend/src/components/ChatNotice.tsx": "Asks the assistant the same question again; nothing was loaded.",
  "core/auth-frontend/src/components/AuthErrorPage.tsx": "Signs in again.",
  "core/dashboards-frontend/src/components/WallDashboardPicker.tsx": "A name inside a sentence.",
  "core/frontend-api/src/components/LazyContribution.tsx":
    "A part whose code did not arrive needs a new page, and this package cannot use @checkstack/ui.",
  "core/status-page-frontend/src/components/public/MailLinkNotice.tsx": "Confirms or ends a subscription again.",
  "core/status-page-frontend/src/public-kit/PublicShell.tsx":
    "The whole public page is missing; its readers do not know what Checkstack is.",
  "core/triage-frontend/src/components/HomeVerdictBar.tsx":
    "The verdict of Home: it says that the answer is unknown, in the place of the answer.",
  "plugins/healthcheck-browser-frontend/src/components/SnapshotPicker.tsx": "Runs the browser steps again.",
};

function walk({ dir, found }: { dir: string; found: string[] }): string[] {
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "generated" && entry.name !== "node_modules") walk({ dir: full, found });
    } else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec|stories|d)\.tsx?$/.test(entry.name)) {
      found.push(full);
    }
  }
  return found;
}

const packages = ["core", "plugins"].flatMap((group) =>
  fs.readdirSync(path.join(ROOT, group)).map((name) => ({ group, name })),
);

const code = (file: string): string => withoutComments({ source: fs.readFileSync(file, "utf8") });

const screens = packages
  .filter(({ name }) => name.endsWith("-frontend") || ["ui", "frontend", "frontend-api"].includes(name))
  .flatMap(({ group, name }) => walk({ dir: path.join(ROOT, group, name, "src"), found: [] }))
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => ({ file: path.relative(ROOT, file), source: code(file) }));

describe("loading and failing look the same everywhere", () => {
  it("finds the patterns it looks for", () => {
    expect(printsRawText({ source: "<p>{extractErrorMessage(error)}</p>" })).toBe(true);
    expect(printsRawText({ source: "<p>{read.error.message}</p>" })).toBe(true);
    expect(printsRawText({ source: "<QueryErrorState error={read.error} />" })).toBe(false);
    expect(ownLoadErrors({ source: "<Button>Try again</Button>" })).toEqual(["Try again"]);
    expect(ownLoadErrors({ source: '<p>{loadErrorText({ thing: "x" })} So.</p>' })).toHaveLength(1);
    expect(ownLoadErrors({ source: '<p>{bad ? "Couldn\'t load it" : null}</p>' })).toHaveLength(1);
    expect(ownLoadErrors({ source: "<p>Couldn&apos;t load SLOs</p>" })).toHaveLength(1);
    expect(ownLoadErrors({ source: '<p>{x && <A title={loadErrorText({ thing: "x" })} />}</p>' })).toEqual([]);
    expect(ownLoadErrors({ source: '<QueryErrorState error={e} resource="x" onRetry={r} />' })).toEqual([]);
    expect(screens.length).toBeGreaterThan(300);
  });

  it("no screen prints the raw text of an error", () => {
    expect(
      screens
        .filter(({ file, source }) => printsRawText({ source }) && !OWN_WORDS.includes(file))
        .map(({ file }) => file),
    ).toEqual([]);
  });

  it("no page loads with a spinner", () => {
    expect(
      screens
        .filter(({ file, source }) => loadsPageWithSpinner({ file, source }))
        .map(({ file }) => file),
    ).toEqual([]);
  });

  it("no screen has its own message for a failed read", () => {
    const hits = screens
      .map(({ file, source }) => ({ file, own: ownLoadErrors({ source }) }))
      .filter(({ own }) => own.length > 0);
    expect(hits.filter(({ file }) => !(file in OWN_MESSAGE))).toEqual([]);
    // An exception that is no longer one leaves the list.
    const files = new Set(hits.map(({ file }) => file));
    expect(Object.keys(OWN_MESSAGE).filter((file) => !files.has(file))).toEqual([]);
  });

  it("every connection test puts a failure into words", () => {
    // Their backends run in the platform's own managers.
    const inBackend: Record<string, string> = {
      queue: "core/backend/src/services/queue-manager.ts",
      cache: "core/backend/src/services/cache-manager.ts",
    };
    const missing = packages
      .filter(({ name }) => name.endsWith("-common"))
      .filter(({ group, name }) =>
        walk({ dir: path.join(ROOT, group, name, "src"), found: [] }).some((file) =>
          code(file).includes("connectionTestResultSchema"),
        ),
      )
      .map(({ group, name }) => ({ group, base: name.replace(/-common$/, "") }))
      .filter(({ group, base }) => {
        const files = inBackend[base]
          ? [path.join(ROOT, inBackend[base])]
          : [`${base}-backend`, `${base}-backend-api`].flatMap((name) =>
              walk({ dir: path.join(ROOT, group, name, "src"), found: [] }),
            );
        return !files.some((file) =>
          /\b(?:runConnectionTest|toConnectionTestResult|egressErrorText)\(/.test(code(file)),
        );
      })
      .map(({ base }) => base);
    expect(missing).toEqual([]);
  });
});
