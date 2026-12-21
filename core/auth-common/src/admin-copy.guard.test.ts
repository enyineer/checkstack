import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Copy guard for the admin surfaces (auth, secrets, GitOps, outbound proxy,
 * plugins, settings, queue, cache). The UI must never show storage units,
 * protocol jargon, raw syntax or "&" in a label where a plain word belongs.
 */
const ROOT = resolve(import.meta.dir, "../../..");
const OWNED = [
  "core/auth-common/src",
  "core/auth-frontend/src",
  "core/secrets-frontend/src",
  "core/gitops-frontend/src",
  "core/outbound-proxy-frontend/src",
  "core/pluginmanager-frontend/src",
  "core/about-frontend/src",
  "core/settings-frontend/src",
  "core/storage-frontend/src",
  "core/queue-frontend/src",
  "core/cache-frontend/src",
  "core/satellite-frontend/src",
  "core/updates-frontend/src",
  "core/usage-reporting-frontend/src",
  "core/announcement-frontend/src",
  "plugins/queue-memory-backend/src",
  "plugins/cache-memory-backend/src",
];

const FORBIDDEN: ReadonlyArray<{ pattern: RegExp; why: string }> = [
  { pattern: /\(stored in (milli)?seconds/i, why: "storage unit in user copy" },
  { pattern: /Untitled artifact/, why: "placeholder title in user copy" },
  { pattern: /OAuth Authorization Server|\bDCR\b/, why: "protocol jargon in user copy" },
  { pattern: /ReadWriteMany|CHECKSTACK_DATA_DIR\//, why: "deployment jargon in user copy" },
  { pattern: /Formula:|avg_job_duration/, why: "formula in user copy" },
  { pattern: /None advertised|Untitled artifact/, why: "unplain empty label" },
  { pattern: /\borganisation\b/i, why: "British spelling (American English)" },
  { pattern: /label: "[^"]*\w & \w[^"]*"/, why: "ampersand in a label (write 'and')" },
  { pattern: /title: "[^"]*\w & \w[^"]*"/, why: "ampersand in a title (write 'and')" },
];

function walk({ dir }: { dir: string }): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".tsbuild" || name === "generated") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk({ dir: full }));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "benchmark.ts") out.push(full);
  }
  return out;
}

describe("admin copy guard", () => {
  it("has no jargon, units or placeholder text in user-facing strings", () => {
    const hits: string[] = [];
    for (const dir of OWNED) {
      const abs = join(ROOT, dir);
      try {
        statSync(abs);
      } catch {
        continue;
      }
      for (const file of walk({ dir: abs })) {
        const lines = readFileSync(file, "utf8").split("\n");
        lines.forEach((line, index) => {
          if (/^\s*(\/\/|\/?\*)/.test(line)) return; // comments are not user copy
          for (const { pattern, why } of FORBIDDEN) {
            if (pattern.test(line)) hits.push(`${file.slice(ROOT.length + 1)}:${index + 1} ${why}`);
          }
        });
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("auth card headings", () => {
  it("every auth card uses the shared AuthCardHeader instead of its own CardTitle", () => {
    const dir = join(ROOT, "core/auth-frontend/src/components");
    const offenders = readdirSync(dir)
      .filter((name) => /Page\.tsx$/.test(name) && !/\.test\./.test(name))
      .filter((name) => /<CardTitle as="h1"/.test(readFileSync(join(dir, name), "utf8")));
    expect(offenders).toEqual([]);
  });
});
