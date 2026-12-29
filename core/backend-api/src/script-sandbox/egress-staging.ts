import type { SandboxPolicy } from "@checkstack/common";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SandboxCapabilities } from "./capabilities";
import { buildNetworkLayer } from "./network";
import type { SpawnHardening } from "./wrapper";

/**
 * Where the supervisor keeps the files that set up a run's egress filter.
 *
 * It is NEVER the run's scratch dir: that one is writable by the confined
 * command, while everything here is read by processes outside the sandbox. The
 * directory is not bound into the namespace when the filesystem is confined.
 */
export interface EgressStaging {
  /** Undefined when this run needs no egress filter (nothing was created). */
  nftRulesetPath: string | undefined;
  /** Write the ruleset the hardening asks for. */
  write(input: { hardening: SpawnHardening }): Promise<void>;
  /** Remove the directory. Never throws. */
  dispose(): Promise<void>;
}

/** Create the staging directory for a run, if its policy needs one. */
export async function createEgressStaging({
  policy,
  caps,
}: {
  policy: SandboxPolicy;
  caps: SandboxCapabilities;
}): Promise<EgressStaging> {
  const decision = policy.enabled
    ? buildNetworkLayer({ policy: policy.network, caps })
    : undefined;
  const needsRuleset =
    decision?.kind === "namespaced" && decision.nftRuleset !== undefined;
  const dir = needsRuleset
    ? await mkdtemp(path.join(tmpdir(), "checkstack-egress-"))
    : undefined;
  const nftRulesetPath =
    dir === undefined ? undefined : path.join(dir, "egress.nft");
  return {
    nftRulesetPath,
    write: async ({ hardening }) => {
      if (nftRulesetPath !== undefined && hardening.nftRuleset !== undefined) {
        await writeFile(nftRulesetPath, hardening.nftRuleset, "utf8");
      }
    },
    dispose: async () => {
      if (dir === undefined) return;
      await rm(dir, { recursive: true, force: true }).catch(() => {
        // Best effort; the OS reaps the temp directory.
      });
    },
  };
}
