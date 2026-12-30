import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { DEFAULT_SANDBOX_PROFILE } from "../core/backend-api/src/script-sandbox/policy";

/**
 * The script-sandbox docs and the installation guides must agree with the
 * shipped sandbox: the default `onUnavailable` is the one the policy ships, the
 * metadata block is described as the toggle it is, and every install route
 * carries the runtime settings the fail-closed default needs (the seccomp
 * profile and the /proc unmask), matching the repository's own examples.
 */
const ROOT = join(import.meta.dir, "..");
const DOCS = join(ROOT, "docs/src/content/docs");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const readDoc = (path: string) => readFileSync(join(DOCS, path), "utf8");

describe("script sandbox docs match the shipped policy", () => {
  const page = readDoc("developer-guide/security/script-sandbox.md");

  it("names the shipped onUnavailable as the default", () => {
    const claimed = [...page.matchAll(/`(degrade|fail)` \(the default\)/g)].map((m) => m[1]);
    const inlineClaims = [
      ...page.matchAll(/onUnavailable: "(degrade|fail)", \/\/ the default/g),
    ].map((m) => m[1]);
    expect(claimed.length + inlineClaims.length).toBeGreaterThan(0);
    for (const value of [...claimed, ...inlineClaims]) {
      expect(value).toBe(DEFAULT_SANDBOX_PROFILE.onUnavailable);
    }
  });

  it("describes the metadata block as a default-on toggle, not always-on", () => {
    expect(DEFAULT_SANDBOX_PROFILE.network.denyLinkLocalAndMetadata).toBe(true);
    expect(page).not.toMatch(/always-on metadata/i);
  });

  it("lists every host requirement of the rootless egress path", () => {
    for (const requirement of ["unshare", "slirp4netns", "nft", "/dev/net/tun"]) {
      expect(page).toContain(requirement);
    }
  });
});

describe("installation guides carry the sandbox runtime settings", () => {
  it("every docker run of the core image passes every security option", () => {
    const guide = readDoc("user-guide/installation/docker.md");
    const runs = [...guide.matchAll(/docker run[\s\S]*?ghcr\.io\/enyineer\/checkstack:\S+/g)]
      .map((m) => m[0])
      .filter((command) => !command.includes("print-seccomp"));
    expect(runs.length).toBeGreaterThan(0);
    for (const command of runs) {
      expect(command).toContain("--security-opt seccomp=checkstack-userns.json");
      expect(command).toContain("--security-opt systempaths=unconfined");
      expect(command).toContain("--security-opt apparmor=unconfined");
    }
  });

  it("the compose guide uses the repository compose file's security_opt", () => {
    const securityOpts = (text: string) =>
      [...text.matchAll(/^\s+#?\s*- (seccomp=\S+|systempaths=\S+|apparmor=\S+)$/gm)].map((m) =>
        // The repository file points into deploy/; the guide downloads the
        // profile next to the compose file. Compare the option, not the path.
        m[1].replace(/=.*\/(checkstack-userns\.json)$/, "=$1"),
      );
    const repo = securityOpts(read("docker-compose.yml"));
    expect(repo).toEqual(["seccomp=checkstack-userns.json", "systempaths=unconfined", "apparmor=unconfined"]);
    const guide = securityOpts(readDoc("user-guide/installation/docker-compose.md"));
    // Core service and the commented satellite block.
    expect(guide).toEqual([...repo, ...repo]);
  });

  it("the Kubernetes guide uses the repository example's seccomp profile and procMount", () => {
    const example = read("deploy/k8s/checkstack-sandbox.yaml");
    const guide = readDoc("user-guide/installation/kubernetes.md");
    const profile = /localhostProfile: (\S+)/.exec(example)?.[1];
    expect(profile).toBeDefined();
    // Core and satellite Deployments.
    expect(guide.split(`localhostProfile: ${profile}`).length - 1).toBe(2);
    expect(example).toContain("procMount: Unmasked");
    expect(guide.split("procMount: Unmasked").length - 1).toBeGreaterThanOrEqual(2);
    const appArmor = /appArmorProfile:\n\s+type: Unconfined/g;
    expect(example.match(appArmor)).toHaveLength(1);
    expect(guide.match(appArmor)).toHaveLength(2);
  });

  // The API server rejects the whole Deployment otherwise.
  it("every pod that unmasks /proc has its own user namespace", () => {
    const podSchema = z.object({
      hostUsers: z.boolean().optional(),
      containers: z.array(
        z.object({ securityContext: z.object({ procMount: z.string().optional() }).optional() }),
      ),
    });
    const deploymentSchema = z.object({
      kind: z.literal("Deployment"),
      spec: z.object({ template: z.object({ spec: podSchema }) }),
    });
    const manifests = [
      read("deploy/k8s/checkstack-sandbox.yaml"),
      ...[...readDoc("user-guide/installation/kubernetes.md").matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]),
    ];
    const unmasked = manifests
      .map((manifest) => deploymentSchema.safeParse(Bun.YAML.parse(manifest)))
      .flatMap((result) => (result.success ? [result.data.spec.template.spec] : []))
      .filter((pod) => pod.containers.some((c) => c.securityContext?.procMount === "Unmasked"));
    // The example, and the core and satellite Deployments of the guide.
    expect(unmasked).toHaveLength(3);
    expect(unmasked.map((pod) => pod.hostUsers)).toEqual([false, false, false]);
  });

  it("the Kubernetes example sets every variable Checkstack refuses to start without", () => {
    const deployment = z
      .object({
        spec: z.object({
          template: z.object({
            spec: z.object({
              containers: z.array(z.object({ env: z.array(z.object({ name: z.string() })) })),
            }),
          }),
        }),
      })
      .parse(Bun.YAML.parse(read("deploy/k8s/checkstack-sandbox.yaml")));
    const names = deployment.spec.template.spec.containers[0]?.env.map((entry) => entry.name);
    expect(names?.toSorted()).toEqual([
      "BASE_URL",
      "BETTER_AUTH_SECRET",
      "DATABASE_URL",
      "ENCRYPTION_MASTER_KEY",
    ]);
  });

  // Half of the settings is worse than none: the container looks set up, and on
  // Ubuntu and Debian every script run fails. So wherever /proc is unmasked, in
  // docs, examples, commands and tests, AppArmor is dealt with right there.
  it("no place unmasks /proc without the AppArmor setting next to it", () => {
    const files = execFileSync(
      "git",
      ["grep", "-lE", "systempaths=unconfined", "--", ":!*CHANGELOG.md", ":!.changeset", ":!.claude", ":!plans", ":!*generated*", ":!scripts/sandbox-docs.test.ts"],
      { cwd: ROOT, encoding: "utf8" },
    ).trim().split("\n");
    expect(files.length).toBeGreaterThan(8);
    const missing = files.flatMap((file) => {
      const lines = read(file).split("\n");
      // A comment explains the settings over a few sentences.
      if (/Dockerfile|\.sh$|\.json$/.test(file)) {
        return lines.some((line) => line.includes("apparmor=unconfined")) ? [] : [file];
      }
      return lines.flatMap((line, index) =>
        /security-opt.*systempaths=unconfined|- systempaths=unconfined/.test(line) &&
        !lines.slice(index, index + 5).some((next) => next.includes("apparmor=unconfined"))
          ? [`${file}:${index + 1}`]
          : [],
      );
    });
    expect(missing).toEqual([]);
  });
});
