import { describe, expect, it } from "bun:test";
import type { ListedArtifact } from "@checkstack/automation-common";
import {
  SYSTEM_RECORDS_LIMIT,
  automationRecordsSectionState,
  groupRecordsByAutomation,
  systemRecordsQueryInput,
} from "./automation-records.logic";

function artifact(overrides: Partial<ListedArtifact>): ListedArtifact {
  return {
    id: "art",
    automationId: "auto-1",
    automationName: "Open incidents",
    runId: "run-1",
    stepId: "step-1",
    actionId: null,
    artifactType: "incident.incident",
    data: {},
    contextKey: null,
    key: "sys-1",
    createdAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  };
}

const labels: Record<string, string> = { "incident.incident": "Incident" };
const typeLabel = (type: string) => labels[type] ?? type;

describe("systemRecordsQueryInput", () => {
  it("asks for the open records keyed by the system", () => {
    expect(systemRecordsQueryInput({ systemId: "sys-1" })).toEqual({
      key: "sys-1",
      state: "open",
      limit: SYSTEM_RECORDS_LIMIT,
    });
  });
});

describe("automationRecordsSectionState", () => {
  it("is visible only with records and reports no count", () => {
    expect(automationRecordsSectionState({ data: undefined })).toEqual({ visible: false });
    expect(automationRecordsSectionState({ data: { items: [] } })).toEqual({ visible: false });
    expect(
      automationRecordsSectionState({ data: { items: [artifact({ id: "a" })] } }),
    ).toEqual({ visible: true });
  });
});

describe("groupRecordsByAutomation", () => {
  it("groups by automation, newest automation and record first", () => {
    const groups = groupRecordsByAutomation({
      typeLabel,
      items: [
        artifact({ id: "a1", automationId: "auto-1", createdAt: new Date("2026-12-01T10:00:00Z") }),
        artifact({
          id: "b1",
          automationId: "auto-2",
          automationName: "Jira triage",
          artifactType: "integration-jira.issue",
          runId: "run-9",
          createdAt: new Date("2026-12-03T10:00:00Z"),
        }),
        artifact({ id: "a2", automationId: "auto-1", createdAt: new Date("2026-12-02T10:00:00Z") }),
      ],
    });
    expect(groups.map((group) => group.automationId)).toEqual(["auto-2", "auto-1"]);
    expect(groups[0]).toMatchObject({
      automationName: "Jira triage",
      editHref: "/automations/auto-2",
    });
    expect(groups[0].records[0]).toMatchObject({
      id: "b1",
      typeLabel: "integration-jira.issue",
      runHref: "/automations/auto-2/runs/run-9",
    });
    expect(groups[1].records.map((record) => record.id)).toEqual(["a2", "a1"]);
    expect(groups[1].records[0].typeLabel).toBe("Incident");
  });

  it("breaks ties by automation name", () => {
    const at = new Date("2026-12-01T10:00:00Z");
    const groups = groupRecordsByAutomation({
      typeLabel,
      items: [
        artifact({ id: "z", automationId: "z", automationName: "Zeta", createdAt: at }),
        artifact({ id: "a", automationId: "a", automationName: "Alpha", createdAt: at }),
      ],
    });
    expect(groups.map((group) => group.automationName)).toEqual(["Alpha", "Zeta"]);
  });

  it("is empty without records", () => {
    expect(groupRecordsByAutomation({ items: [], typeLabel })).toEqual([]);
  });
});
