import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ActionInfo, TriggerInfo } from "@checkstack/automation-common";
import { AddItemDialogView } from "./AddItemDialog";
import type { AddPayload, AddPoint } from "./add-dialog.logic";

const triggers = [
  {
    qualifiedId: "incident.created",
    displayName: "Incident created",
    description: "An incident was opened",
    category: "Incidents",
    ownerPluginId: "incident",
    payloadSchema: {},
  },
] as TriggerInfo[];

const actions = [
  {
    qualifiedId: "jira.create-issue",
    displayName: "Create issue",
    description: "Open a Jira issue",
    category: "Jira",
    ownerPluginId: "integration-jira",
    configSchema: {},
  },
  {
    qualifiedId: "notification.notify",
    displayName: "Notify user",
    description: "Send a notification",
    category: "Notifications",
    ownerPluginId: "notification",
    configSchema: {},
  },
] as ActionInfo[];

function renderDialog({ addPoint }: { addPoint: AddPoint }) {
  const added: AddPayload[] = [];
  const closed: boolean[] = [];
  const utils = render(
    <AddItemDialogView
      open
      onOpenChange={(open) => closed.push(!open)}
      addPoint={addPoint}
      onAdd={(payload) => added.push(payload)}
      triggers={triggers}
      actions={actions}
    />,
  );
  return { ...utils, added, closed };
}

const tabLabels = () =>
  [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim());
const search = () => document.querySelector('input[aria-label="Search"]') as HTMLInputElement;
const selectedOption = () =>
  document.querySelector('[role="option"][aria-selected="true"]')?.textContent ?? "";

describe("AddItemDialog", () => {
  afterEach(() => cleanup());

  it("shows only the tabs valid at the add point, with its own tab selected", () => {
    renderDialog({ addPoint: "actions" });
    expect(tabLabels()).toEqual(["Conditions", "Actions", "Building blocks"]);
    expect(
      document.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
    ).toContain("Actions");
    cleanup();

    renderDialog({ addPoint: "triggers" });
    // A single tab needs no tab strip.
    expect(tabLabels()).toEqual([]);
    expect(document.body.textContent).toContain("Incident created");
  });

  it("moves the highlight with the arrow keys and adds with Enter", () => {
    const { added, closed } = renderDialog({ addPoint: "actions" });
    expect(selectedOption()).toContain("Create issue");
    act(() => {
      fireEvent.keyDown(search(), { key: "ArrowDown" });
    });
    expect(selectedOption()).toContain("Notify user");
    // The preview shows the highlighted item's help text.
    expect(document.body.textContent).toContain("Send a notification");
    act(() => {
      fireEvent.keyDown(search(), { key: "Enter" });
    });
    expect(added).toEqual([{ type: "provider-action", qualifiedId: "notification.notify" }]);
    expect(closed).toEqual([true]);
  });

  it("sends typing to the search box", () => {
    renderDialog({ addPoint: "actions" });
    const option = document.querySelector('[role="option"]') as HTMLElement;
    act(() => {
      fireEvent.keyDown(option, { key: "n" });
    });
    expect(search().value).toBe("n");
    expect(document.activeElement).toBe(search());
  });

  it("adds building blocks and condition steps from their tabs", () => {
    const { added } = renderDialog({ addPoint: "actions" });
    const blocksTab = [...document.querySelectorAll('[role="tab"]')].find((tab) =>
      tab.textContent?.includes("Building blocks"),
    ) as HTMLElement;
    act(() => blocksTab.click());
    const choose = [...document.querySelectorAll('[role="option"]')].find((option) =>
      option.textContent?.includes("Choose"),
    ) as HTMLElement;
    act(() => choose.click());
    expect(added).toEqual([{ type: "action-kind", kind: "choose" }]);
  });
});

const outcomeTriggers = [
  ...triggers,
  {
    qualifiedId: "healthcheck.system_unhealthy",
    displayName: "System becomes unhealthy",
    category: "health",
    ownerPluginId: "healthcheck",
    payloadSchema: {},
    outcome: {
      domain: "health",
      entityKind: "system_health",
      shape: "state",
      targetDimensions: ["systems", "groups"],
      conditionLabel: "System is unhealthy",
    },
  },
  {
    qualifiedId: "incident.opened_for_system",
    displayName: "Incident opened",
    category: "incidents",
    ownerPluginId: "incident",
    payloadSchema: {},
    outcome: {
      domain: "incidents",
      entityKind: "incident",
      shape: "event",
      targetDimensions: ["systems"],
    },
  },
] as TriggerInfo[];

function renderOutcomeDialog({ addPoint }: { addPoint: AddPoint }) {
  const added: AddPayload[] = [];
  const utils = render(
    <AddItemDialogView
      open
      onOpenChange={() => {}}
      addPoint={addPoint}
      onAdd={(payload) => added.push(payload)}
      triggers={outcomeTriggers}
      actions={actions}
      // Stand-in for the connected picker: one button picks a group.
      renderTargetPicker={({ onChange, dimensions }) => (
        <button type="button" data-dimensions={dimensions.join(",")} onClick={() => onChange({ groups: ["g1"] })}>
          Pick group
        </button>
      )}
    />,
  );
  return { ...utils, added };
}

const openTargetPicker = () => {
  const toggle = [...document.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Pick the systems first"),
  ) as HTMLElement;
  act(() => toggle.click());
};

describe("AddItemDialog outcomes", () => {
  afterEach(() => cleanup());

  it("opens trigger adding on Outcomes, with generic events under Advanced: events", () => {
    renderOutcomeDialog({ addPoint: "triggers" });
    expect(tabLabels()).toEqual(["Outcomes", "Advanced: events"]);
    expect(
      document.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
    ).toContain("Outcomes");
    const options = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(options.some((text) => text?.includes("System becomes unhealthy"))).toBe(true);
    expect(options.some((text) => text?.includes("Incident created"))).toBe(false);
    // The target picker is collapsed until asked for.
    expect([...document.querySelectorAll("button")].some((b) => b.textContent === "Pick group")).toBe(false);
    openTargetPicker();
    // The header picker is offered every dimension any outcome supports.
    const pick = [...document.querySelectorAll("button")].find((b) => b.textContent === "Pick group")!;
    expect(pick.dataset.dimensions).toBe("systems,groups");
  });

  it("filters by the target picked first and carries it into the new trigger", () => {
    const { added } = renderOutcomeDialog({ addPoint: "triggers" });
    openTargetPicker();
    const pick = [...document.querySelectorAll("button")].find((b) => b.textContent === "Pick group")!;
    act(() => pick.click());
    const options = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    // The incident outcome cannot target groups, so it is filtered out.
    expect(options.some((text) => text?.includes("Incident opened"))).toBe(false);
    act(() => {
      fireEvent.keyDown(search(), { key: "Enter" });
    });
    expect(added).toEqual([
      {
        type: "outcome-trigger",
        event: "healthcheck.system_unhealthy",
        target: { groups: ["g1"] },
      },
    ]);
  });

  it("offers condition labels where conditions are added", () => {
    const { added } = renderOutcomeDialog({ addPoint: "conditions" });
    expect(tabLabels()).toEqual(["Outcomes", "Conditions"]);
    expect(selectedOption()).toContain("System is unhealthy");
    act(() => {
      fireEvent.keyDown(search(), { key: "Enter" });
    });
    expect(added).toEqual([
      { type: "outcome-condition", outcomeId: "healthcheck.system_unhealthy" },
    ]);
  });
});
