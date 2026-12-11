import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/src/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  gitopsAccess,
  gitopsSyncFailingProblem,
  gitopsSyncHealthAlertType,
} from "@checkstack/gitops-common";
import {
  buildGitopsSyncProblemDispatch,
  createGitopsSyncProblemReporter,
  type GitopsProviderProblemRow,
} from "./problems";

const MIN = 60_000;
const provider: GitopsProviderProblemRow = {
  id: "prov-1",
  type: "github",
  target: "acme/infra",
  syncInterval: 300,
};

function harness() {
  const sent: Array<ReturnType<typeof buildGitopsSyncProblemDispatch>> = [];
  const sim = createInMemoryProblems(
    gitopsSyncFailingProblem,
    { notify: async (context) => void sent.push(buildGitopsSyncProblemDispatch({ context })) },
    { defaultFollowerUserIds: ["admin-1"] },
  );
  const report = createGitopsSyncProblemReporter({
    handle: sim.handle,
    loadProvider: async (id) => (id === provider.id ? provider : null),
    now: () => sim.date(),
  });
  return { sim, sent, report };
}

describe("GitOps sync failing problem", () => {
  it("opens on a failed sync and tells provider readers without a follow", async () => {
    const { sim, sent, report } = harness();
    await report({ providerId: "prov-1", error: "401 Bad credentials" });
    expect(sim.problems()[0]!.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.alertTypeId).toBe(gitopsSyncHealthAlertType.alertTypeId);
    expect(sent[0]!.title).toBe("GitOps sync failing: github acme/infra");
    expect(sent[0]!.body).toContain("401 Bad credentials");
    expect(sent[0]!.defaultFollowerUserIds).toEqual(["admin-1"]);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
  });

  it("recovers one sync interval after the next successful sync", async () => {
    const { sim, sent, report } = harness();
    await report({ providerId: "prov-1", error: "timeout" });
    await sim.advance(5 * MIN);
    await report({ providerId: "prov-1", error: null });
    expect(sim.problems()[0]!.state).toBe("recovering");
    await sim.advance(5 * MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual([
      "GitOps sync failing: github acme/infra",
      "GitOps sync recovered: github acme/infra",
    ]);
  });

  it("a successful sync with nothing open and a deleted provider report nothing", async () => {
    const { sim, sent, report } = harness();
    await report({ providerId: "prov-1", error: null });
    await report({ providerId: "gone", error: "Provider not found" });
    expect(sim.problems()).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("is readable only with the global provider read rule", () => {
    const key = { providerId: "prov-1" };
    const kind = gitopsSyncFailingProblem;
    expect(
      canReadProblemOfKind({ kind, key, facts: staticGateFacts({ rules: [gitopsAccess.provider.read] }) }),
    ).toBe(true);
    expect(
      canReadProblemOfKind({ kind, key, facts: staticGateFacts({ rules: [gitopsAccess.provenance.read] }) }),
    ).toBe(false);
    expect(canReadProblemOfKind({ kind, key, facts: staticGateFacts({}) })).toBe(false);
    expect(canReadProblemOfKind({ kind, key, facts: staticGateFacts({ isService: true }) })).toBe(true);
    expect(kind.defaultFollowers).toBe("gate-rule-holders");
  });
});
