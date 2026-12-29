import { describe, it, expect } from "bun:test";
import { jiraAccess } from "@checkstack/integration-jira-common";
import type { IssueSnapshot } from "./issue-snapshot";
import { buildIssueChangedPayload } from "./poller";
import {
  createJiraIssueTriggers,
  isIssueCreated,
  isIssueDeleted,
  isIssueMatched,
  isIssueStatusChanged,
  isIssueUnmatched,
  isIssueUpdated,
  issueLifecyclePhase,
  issueChangedPayloadSchema,
  JIRA_ISSUE_TRIGGER_EVENT_IDS,
} from "./triggers";
import { snapshot } from "./test-fixtures";

const CONNECTION = "conn-1";

function payload({
  previous,
  current,
  deleted = false,
}: {
  previous?: IssueSnapshot;
  current: IssueSnapshot;
  deleted?: boolean;
}) {
  return buildIssueChangedPayload({
    event: deleted ? "deleted" : previous ? "updated" : "created",
    connectionId: CONNECTION,
    baseUrl: "https://acme.atlassian.net/",
    previous,
    current,
  });
}

/** The user's lifecycle filter: project OPS, component API, label "checkstack". */
const lifecycleFilter = {
  connectionId: CONNECTION,
  projectKey: "OPS",
  components: [{ name: "API" }],
  labels: [{ label: "checkstack" }],
  excludeDone: true,
};

describe("issue-changed payload", () => {
  it("is valid against the published payload schema and carries a per-issue context key", () => {
    const p = payload({ current: snapshot({ issueKey: "OPS-9" }) });
    expect(issueChangedPayloadSchema.parse(p)).toEqual(p);
    expect(p.contextKey).toBe("conn-1:OPS-9");
    expect(p.issueUrl).toBe("https://acme.atlassian.net/browse/OPS-9");
    expect(p.previous).toBeNull();
  });
});

describe("gates ignore other connections and invalid configs", () => {
  const p = payload({ current: snapshot() });
  it("other connection", () => {
    expect(isIssueCreated(p, { connectionId: "other", projectKey: "OPS" })).toBe(false);
  });
  it("half-filled config", () => {
    expect(isIssueCreated(p, { connectionId: CONNECTION })).toBe(false);
    expect(isIssueCreated(p, undefined)).toBe(false);
  });
});

describe("issue_created", () => {
  it("fires for a new matching issue only", () => {
    const match = snapshot({ labels: ["checkstack"], components: ["API"] });
    expect(isIssueCreated(payload({ current: match }), lifecycleFilter)).toBe(true);
    expect(isIssueCreated(payload({ current: snapshot() }), lifecycleFilter)).toBe(false);
    expect(
      isIssueCreated(payload({ previous: match, current: { ...match, summary: "x" } }), lifecycleFilter),
    ).toBe(false);
  });

  it("fires for any new issue in the project when no component/label is set", () => {
    expect(
      isIssueCreated(payload({ current: snapshot() }), {
        connectionId: CONNECTION,
        projectKey: "OPS",
      }),
    ).toBe(true);
  });
});

describe("issue_updated", () => {
  const before = snapshot({ labels: ["checkstack"], components: ["API"] });
  const summaryChanged = payload({ previous: before, current: { ...before, summary: "New" } });

  it("fires on any tracked change of a matching issue", () => {
    expect(isIssueUpdated(summaryChanged, lifecycleFilter)).toBe(true);
  });

  it("can be narrowed to one changed field", () => {
    expect(isIssueUpdated(summaryChanged, { ...lifecycleFilter, changedField: "summary" })).toBe(true);
    expect(isIssueUpdated(summaryChanged, { ...lifecycleFilter, changedField: "status" })).toBe(false);
  });

  it("does not fire for created events", () => {
    expect(isIssueUpdated(payload({ current: before }), lifecycleFilter)).toBe(false);
  });

  it("does not fire for the change that makes an issue start or stop matching", () => {
    const plain = { ...before, labels: [] };
    expect(isIssueUpdated(payload({ previous: plain, current: before }), lifecycleFilter)).toBe(false);
    expect(isIssueUpdated(payload({ previous: before, current: plain }), lifecycleFilter)).toBe(false);
  });
});

describe("lifecycle: issue_matched / issue_unmatched", () => {
  const plain = snapshot({ components: ["API"] });
  const labeled = { ...plain, labels: ["checkstack"] };

  it("matched: created already matching", () => {
    expect(isIssueMatched(payload({ current: labeled }), lifecycleFilter)).toBe(true);
  });

  it("matched: the keyword (label) is added later", () => {
    const p = payload({ previous: plain, current: labeled });
    expect(isIssueMatched(p, lifecycleFilter)).toBe(true);
    expect(isIssueUnmatched(p, lifecycleFilter)).toBe(false);
  });

  it("matched: does not re-fire while the issue keeps matching", () => {
    const p = payload({ previous: labeled, current: { ...labeled, summary: "edited" } });
    expect(isIssueMatched(p, lifecycleFilter)).toBe(false);
    expect(isIssueUnmatched(p, lifecycleFilter)).toBe(false);
  });

  it("unmatched: the keyword (label) is removed", () => {
    const p = payload({ previous: labeled, current: plain });
    expect(isIssueUnmatched(p, lifecycleFilter)).toBe(true);
    expect(isIssueMatched(p, lifecycleFilter)).toBe(false);
  });

  it("unmatched: the issue is closed (excludeDone)", () => {
    const closed = { ...labeled, status: "Done", statusCategory: "done" as const };
    expect(isIssueUnmatched(payload({ previous: labeled, current: closed }), lifecycleFilter)).toBe(true);
    // Without excludeDone, closing keeps it matching.
    expect(
      isIssueUnmatched(payload({ previous: labeled, current: closed }), {
        ...lifecycleFilter,
        excludeDone: false,
      }),
    ).toBe(false);
  });

  it("matched: a closed issue is reopened (excludeDone)", () => {
    const closed = { ...labeled, status: "Done", statusCategory: "done" as const };
    expect(isIssueMatched(payload({ previous: closed, current: labeled }), lifecycleFilter)).toBe(true);
  });

  it("unmatched: the component is removed", () => {
    const p = payload({ previous: labeled, current: { ...labeled, components: [] } });
    expect(isIssueUnmatched(p, lifecycleFilter)).toBe(true);
  });

  it("never fires for an issue that never matched", () => {
    const other = snapshot({ components: ["Web"] });
    const p = payload({ previous: other, current: { ...other, labels: ["checkstack"] } });
    expect(isIssueMatched(p, lifecycleFilter)).toBe(false);
    expect(isIssueUnmatched(p, lifecycleFilter)).toBe(false);
  });
});

describe("deletion", () => {
  const labeled = snapshot({ components: ["API"], labels: ["checkstack"] });
  const gone = payload({ previous: labeled, current: labeled, deleted: true });

  it("a deleted matching issue stops matching and fires issue_deleted", () => {
    expect(isIssueUnmatched(gone, lifecycleFilter)).toBe(true);
    expect(isIssueDeleted(gone, lifecycleFilter)).toBe(true);
  });

  it("fires none of the other triggers", () => {
    expect(isIssueMatched(gone, lifecycleFilter)).toBe(false);
    expect(isIssueUpdated(gone, lifecycleFilter)).toBe(false);
    expect(isIssueCreated(gone, lifecycleFilter)).toBe(false);
    expect(
      isIssueStatusChanged(gone, { connectionId: CONNECTION, projectKey: "OPS" }),
    ).toBe(false);
  });

  it("ignores deleted issues that never matched", () => {
    const other = snapshot({ components: ["Web"] });
    const p = payload({ previous: other, current: other, deleted: true });
    expect(isIssueUnmatched(p, lifecycleFilter)).toBe(false);
    expect(isIssueDeleted(p, lifecycleFilter)).toBe(false);
  });
});

describe("issue_lifecycle phase", () => {
  const plain = snapshot({ components: ["API"] });
  const labeled = { ...plain, labels: ["checkstack"] };

  it("maps each change to exactly one phase for this automation's filter", () => {
    expect(issueLifecyclePhase(payload({ current: labeled }), lifecycleFilter)).toBe("opened");
    expect(issueLifecyclePhase(payload({ previous: plain, current: labeled }), lifecycleFilter)).toBe("opened");
    expect(
      issueLifecyclePhase(payload({ previous: labeled, current: { ...labeled, summary: "x" } }), lifecycleFilter),
    ).toBe("updated");
    expect(issueLifecyclePhase(payload({ previous: labeled, current: plain }), lifecycleFilter)).toBe("closed");
    expect(
      issueLifecyclePhase(payload({ previous: labeled, current: labeled, deleted: true }), lifecycleFilter),
    ).toBe("closed");
  });

  it("is undefined for changes outside the filter", () => {
    const other = snapshot({ components: ["Web"] });
    expect(issueLifecyclePhase(payload({ previous: other, current: { ...other, summary: "y" } }), lifecycleFilter)).toBeUndefined();
    expect(issueLifecyclePhase(payload({ current: labeled }), { connectionId: "nope", projectKey: "OPS" })).toBeUndefined();
  });

  it("projects the phase into the payload for the run", async () => {
    const lifecycle = createJiraIssueTriggers().find((t) => t.id === "issue_lifecycle")!;
    const p = payload({ previous: labeled, current: plain });
    expect(await lifecycle.evaluateConfig?.({ payload: p, config: lifecycleFilter })).toBe(true);
    expect(await lifecycle.projectPayload?.({ payload: p, config: lifecycleFilter })).toMatchObject({ lifecycle: "closed", issueKey: "OPS-1" });
  });
});

describe("issue_status_changed", () => {
  const open = snapshot({ components: ["API"], labels: ["checkstack"] });
  const done = { ...open, status: "Closed", statusCategory: "done" as const };
  const base = {
    connectionId: CONNECTION,
    projectKey: "OPS",
    labels: [{ label: "checkstack" }],
  };

  it("fires on a transition of a matching issue, even into Done", () => {
    expect(isIssueStatusChanged(payload({ previous: open, current: done }), base)).toBe(true);
  });

  it("can be narrowed to a target category or status name", () => {
    const p = payload({ previous: open, current: done });
    expect(isIssueStatusChanged(p, { ...base, toStatusCategory: "done" })).toBe(true);
    expect(isIssueStatusChanged(p, { ...base, toStatusCategory: "indeterminate" })).toBe(false);
    expect(isIssueStatusChanged(p, { ...base, toStatus: "closed" })).toBe(true);
    expect(isIssueStatusChanged(p, { ...base, toStatus: "Resolved" })).toBe(false);
  });

  it("does not fire without a status change", () => {
    expect(
      isIssueStatusChanged(payload({ previous: open, current: { ...open, summary: "x" } }), base),
    ).toBe(false);
  });
});

describe("createJiraIssueTriggers", () => {
  it("registers seven hook-backed, connection-scoped triggers with the advertised ids", () => {
    const triggers = createJiraIssueTriggers();
    expect(triggers.map((t) => `integration-jira.${t.id}`).toSorted()).toEqual(
      [...JIRA_ISSUE_TRIGGER_EVENT_IDS].toSorted(),
    );
    for (const t of triggers) {
      expect(t.hook).toBeDefined();
      expect(t.evaluateConfig).toBeDefined();
      expect(t.connectionProviderId).toBe("integration-jira.jira");
      expect(t.config?.schema).toBeDefined();
    }
  });
});

describe("who may receive Jira issues", () => {
  it("every issue trigger needs the rule of the search action", () => {
    const triggers = createJiraIssueTriggers();
    expect(triggers).toHaveLength(JIRA_ISSUE_TRIGGER_EVENT_IDS.length);
    for (const trigger of triggers) {
      expect(trigger.requiredAccessRules).toEqual([jiraAccess.searchIssues]);
    }
  });
});
