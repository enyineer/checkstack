import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

/**
 * Guard: a page never leads with the name of an environment variable. Whoever
 * reads "Set by your server administrator." understands it; the names are for
 * the one who starts the server, behind a `<Disclosure>` ("How to change this").
 */
const ENV_NAME =
  /\b(?:CHECKSTACK_[A-Z_]+|DO_NOT_TRACK|(?:HTTPS?|NO)_PROXY|NODE_EXTRA_CA_CERTS)\b/g;

/** Files whose text IS a command or a file to copy. */
const TO_COPY: Record<string, string> = {
  "core/api-docs-frontend/src/EndpointDetailPanel.tsx":
    "the example request reads the key from a variable of the caller",
  "core/satellite-frontend/src/components/SatelliteTokenDialog.tsx":
    "the settings to start the satellite with",
};

/** Env names in the text of a component, outside comments and disclosures. */
function envNamesShown({ source }: { source: string }): string[] {
  const shown = source
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/^\s*\/\/.*$/gm, "")
    .replaceAll(/<Disclosure\b[\s\S]*?<\/Disclosure>/g, "");
  // An imported constant is code, its name is never on the page.
  const imported = new Set(
    [...source.matchAll(/^import\s[\s\S]*?from\s/gm)].flatMap(
      ([statement]) => statement.match(ENV_NAME) ?? [],
    ),
  );
  return (shown.match(ENV_NAME) ?? []).filter((name) => !imported.has(name));
}

describe("environment variables in the UI", () => {
  it("sees a name on the page and not one behind a disclosure", () => {
    expect(envNamesShown({ source: "<p>Set DO_NOT_TRACK.</p>" })).toEqual([
      "DO_NOT_TRACK",
    ]);
    expect(
      envNamesShown({
        source: '<Disclosure label="x"><p>DO_NOT_TRACK</p></Disclosure>',
      }),
    ).toEqual([]);
  });

  it("does not take an imported constant for one", () => {
    expect(
      envNamesShown({
        source: 'import { CHECKSTACK_API_VERSION } from "x";\n<p>{CHECKSTACK_API_VERSION}</p>',
      }),
    ).toEqual([]);
  });

  it("no component shows one outside a disclosure", () => {
    const found = [
      ...new Glob("{core,plugins}/*-frontend/src/**/*.tsx").scanSync({
        cwd: ROOT,
      }),
    ]
      .filter((file) => !file.includes(".test.") && TO_COPY[file] === undefined)
      .toSorted()
      .flatMap((file) =>
        envNamesShown({
          source: readFileSync(path.join(ROOT, file), "utf8"),
        }).map((name) => `${file}: ${name}`),
      );
    expect(found).toEqual([]);
  });
});
