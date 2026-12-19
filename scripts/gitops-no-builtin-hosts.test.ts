import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard: the GitOps PLATFORM packages know no repository host.
 *
 * GitHub and GitLab are provider types contributed by their own plugins
 * (`plugins/gitops-github-backend`, `plugins/gitops-gitlab-backend`) on the same
 * contract a third party uses. A host's id, brand icon or link format inside a
 * platform package means a new host needs a platform edit (the closed
 * `"github" | "gitlab"` union, the hard-coded `ProviderTypeIcon` and
 * `deriveSourceUrl` this guard replaced).
 */
const ROOT = path.join(import.meta.dir, "..");
const PLATFORM = [
  "core/gitops-backend/src",
  "core/gitops-backend-api/src",
  "core/gitops-common/src",
  "core/gitops-frontend/src",
];

/** A quoted host id, a brand icon component, or a host-keyed branch. */
const HOST_LITERAL =
  /["'`](?:github|gitlab|bitbucket|gitea)["'`]|\b(?:GithubIcon|GitlabIcon)\b|providerType\s*===/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".tsbuild") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name) &&
      entry.name !== "test-provider-forms.ts"
    ) {
      out.push(full);
    }
  }
  return out;
}

describe("gitops platform packages are host-agnostic", () => {
  it("name no repository host in source", () => {
    const offenders: string[] = [];
    for (const dir of PLATFORM) {
      for (const file of sourceFiles(path.join(ROOT, dir))) {
        const lines = fs.readFileSync(file, "utf8").split("\n");
        lines.forEach((line, index) => {
          if (HOST_LITERAL.test(line))
            offenders.push(
              `${path.relative(ROOT, file)}:${index + 1}: ${line.trim()}`,
            );
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  it("ship no built-in provider type in the registry module", () => {
    const text = fs.readFileSync(
      path.join(ROOT, "core/gitops-backend/src/provider-types.ts"),
      "utf8",
    );
    expect(text).not.toMatch(
      /BUILTIN_PROVIDER_TYPES|createDefaultProviderTypeRegistry/,
    );
  });

  it("qualify every provider type id with the contributing plugin", () => {
    const text = fs.readFileSync(
      path.join(ROOT, "core/gitops-backend/src/provider-types.ts"),
      "utf8",
    );
    expect(text).not.toContain('idMode: "global"');
  });
});
