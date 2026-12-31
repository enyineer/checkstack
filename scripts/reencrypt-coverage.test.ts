import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { CIPHERTEXT_COLUMNS } from "../core/backend/src/services/reencrypt-secrets";

/**
 * Guard: the key rotation command knows every place that keeps ciphertext.
 *
 * What it does not know stays under the old key, and stops being readable as
 * soon as an operator drops that key. So every source file that encrypts with
 * the platform key says here where the result is stored.
 */
const ROOT = path.join(import.meta.dir, "..");

/** File -> the table(s) of `CIPHERTEXT_COLUMNS`, or why nothing stays stored. */
const ENCRYPTING_FILES: Record<string, { tables: string[] } | { notStored: string }> = {
  "core/ai-backend/src/propose-apply/payload-seal.ts": {
    notStored: "A change waiting for its confirmation, which expires after some minutes.",
  },
  // `encryptConfigSecrets`, used by the config service alone.
  "core/backend-api/src/config-secrets.ts": { tables: ["plugin_configs"] },
  "core/gitops-backend/src/provider-config.ts": { tables: ["providers"] },
  "core/gitops-backend/src/router.ts": { tables: ["providers"] },
  "plugins/secrets-backend-local/src/store.ts": { tables: ["secrets"] },
  "core/satellite-backend/src/test-run-router.ts": {
    notStored: "A test run in the shared cache, gone after some minutes.",
  },
  "core/backend/src/services/reencrypt-secrets.ts": {
    notStored: "The rotation itself.",
  },
};

const importsNamed = ({ source, name }: { source: string; name: string }) =>
  new RegExp(String.raw`import\s*\{[^}]*\b${name}\b[^}]*\}\s*from`).test(source);

function filesImporting({ name }: { name: string }): string[] {
  const glob = new Glob("{core,plugins}/*/{src,scripts}/**/*.ts");
  return [...glob.scanSync({ cwd: ROOT })]
    .filter((file) => !file.includes("node_modules") && !file.includes(".test."))
    .filter((file) =>
      importsNamed({ source: readFileSync(path.join(ROOT, file), "utf8"), name }),
    )
    .toSorted();
}

describe("key rotation coverage", () => {
  it("knows every file that encrypts with the platform key", () => {
    expect(filesImporting({ name: "encrypt" })).toEqual(
      Object.keys(ENCRYPTING_FILES).toSorted(),
    );
    expect(filesImporting({ name: "encryptConfigSecrets" })).toEqual([
      "core/backend/src/services/config-service.ts",
    ]);
  });

  it("covers every table they store ciphertext in", () => {
    const covered = new Set(CIPHERTEXT_COLUMNS.map((column) => column.table));
    const needed = Object.values(ENCRYPTING_FILES).flatMap((entry) =>
      "tables" in entry ? entry.tables : [],
    );
    expect(needed.filter((table) => !covered.has(table))).toEqual([]);
  });
});
