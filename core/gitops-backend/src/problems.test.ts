import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { resolveStoredText } from "@checkstack/common";
import { normalizeStory, canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  gitopsAccess,
  gitopsSyncFailingProblem,
  gitopsSyncHealthAlertType,
} from "@checkstack/gitops-common";
import {
  buildGitopsSyncProblemDispatch,
  buildGitopsSyncStory,
  createGitopsSyncProblemReporter,
  type GitopsProviderProblemRow,
} from "./problems";

const MIN = 60_000;
const provider: GitopsProviderProblemRow = {
  id: "prov-1",
  type: "github",
  target: "acme/infra",
  syncInterval: 300,
  typeLabel: "GitHub",
};

function harness() {
  const sent: Array<ReturnType<typeof buildGitopsSyncProblemDispatch>> = [];
  const sim = createInMemoryProblems({ kind: gitopsSyncFailingProblem, notify: async (context) => void sent.push(buildGitopsSyncProblemDispatch({ context })), defaultFollowerUserIds: ["admin-1"] });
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
    expect(sent[0]!.title).toBe("GitOps sync failing: GitHub acme/infra");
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
      "GitOps sync failing: GitHub acme/infra",
      "GitOps sync recovered: GitHub acme/infra",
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

describe("GitOps sync title", () => {
  it("never carries the provider type id, in the title, summary or notification", async () => {
    const { sim, sent, report } = harness();
    await report({ providerId: "prov-1", error: "boom" });
    const problem = sim.problems()[0]!;
    expect(problem.title).not.toContain("github");
    expect(problem.summary).not.toContain("github");
    expect(sent[0]!.title).not.toMatch(/gitops-/);
  });
});

describe("GitOps sync story", () => {
  it("names the repository and host and carries the error without the Error prefix", () => {
    const story = normalizeStory({
      story: buildGitopsSyncStory({ provider, error: "Error: 401 Bad credentials" }),
    });
    expect(resolveStoredText(story.headline)).toBe("GitOps sync from 'acme/infra' on GitHub failed");
    const group = story.findings[0]!;
    expect(resolveStoredText(group.symptom)).toBe("Could not read the repository");
    const item = group.items[0]!;
    expect(resolveStoredText(item.label)).toBe("acme/infra");
    expect(resolveStoredText(item.context!)).toBe("On GitHub");
    expect(item.state).toBe("failing");
    expect(item.facts.map((f) => [resolveStoredText(f.field), f.value])).toEqual([
      ["Error", "401 Bad credentials"],
      ["Synced every", "5 minutes"],
    ]);
  });

  it("reads as recovered on success, with the same ids", () => {
    const bad = buildGitopsSyncStory({ provider, error: "timeout" });
    const ok = buildGitopsSyncStory({ provider, error: null });
    expect(resolveStoredText(ok.headline)).toBe("GitOps sync from 'acme/infra' on GitHub works again");
    expect(ok.findings[0]!.items[0]!.state).toBe("ok");
    const ids = (s: typeof bad) => s.findings.map((g) => [g.id, g.items.map((i) => i.id)]);
    expect(ids(bad)).toEqual(ids(ok));
  });

  it("links the provider as subject and as the next step", () => {
    const { links } = buildGitopsSyncStory({ provider, error: "x" });
    expect(links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["gitops", "provider", "prov-1", "subject"],
      ["gitops", "provider", "prov-1", "primary"],
    ]);
    expect(resolveStoredText(links[1]!.label)).toBe("Open GitOps provider");
  });

  it("is sent on the open and the clear report", async () => {
    const sim = createInMemoryProblems({ kind: gitopsSyncFailingProblem });
    const stories: string[] = [];
    const report = createGitopsSyncProblemReporter({
      handle: {
        report: async (input) => {
          stories.push(resolveStoredText(input.story!.headline));
          return sim.handle.report(input);
        },
      },
      loadProvider: async () => provider,
    });
    await report({ providerId: "prov-1", error: "boom" });
    await report({ providerId: "prov-1", error: null });
    expect(stories).toEqual([
      "GitOps sync from 'acme/infra' on GitHub failed",
      "GitOps sync from 'acme/infra' on GitHub works again",
    ]);
  });
});
