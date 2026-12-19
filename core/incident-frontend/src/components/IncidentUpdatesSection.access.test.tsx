import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import {
  incidentAccess,
  type IncidentUpdate,
} from "@checkstack/incident-common";

// Snapshot the real module before mocking so it can be restored (module mocks
// are process-global).
const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
  useMentionResolution: () => ({ resolveMention: undefined }),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { IncidentUpdatesSection } = await import("./IncidentUpdatesSection");

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const OPERATE = ruleId(incidentAccess.incident.operate);
const MANAGE = ruleId(incidentAccess.incident.manage);

const update = (createdBy: string): IncidentUpdate => ({
  id: "u1",
  incidentId: "inc-1",
  message: "Investigating",
  visibility: "public",
  createdAt: new Date("2026-07-01T01:00:00Z"),
  createdBy,
});

function renderSection({ updates }: { updates: IncidentUpdate[] }) {
  return render(
    <ToastProvider>
<ConfirmProvider>
      <IncidentUpdatesSection
        incidentId="inc-1"
        currentStatus="investigating"
        updates={updates}
        onChanged={() => {}}
      />
    </ConfirmProvider>
</ToastProvider>,
  );
}

describe("IncidentUpdatesSection: respond (operate) vs manage controls", () => {
  beforeEach(() => {
    harness.reset();
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "me" } } }),
    });
  });

  it("shows no controls to a viewer without the operate rule", () => {
    harness.hold(["incident.incident.read"]);
    const { queryByText, queryByLabelText } = renderSection({
      updates: [update("me")],
    });
    expect(queryByText("Add update")).toBeNull();
    expect(queryByLabelText("Edit update")).toBeNull();
    expect(queryByLabelText("Delete update")).toBeNull();
  });

  it("lets a responder post updates and edit their own, but not delete", () => {
    harness.hold([OPERATE]);
    const { queryByText, queryByLabelText } = renderSection({
      updates: [update("me")],
    });
    expect(queryByText("Add update")).not.toBeNull();
    expect(queryByLabelText("Edit update")).not.toBeNull();
    expect(queryByLabelText("Delete update")).toBeNull();
  });

  it("keeps a responder off other people's updates", () => {
    harness.hold([OPERATE]);
    const { queryByLabelText } = renderSection({ updates: [update("someone")] });
    expect(queryByLabelText("Edit update")).toBeNull();
  });

  it("lets a manager edit and delete any update", () => {
    harness.hold([MANAGE]);
    const { queryByLabelText } = renderSection({ updates: [update("someone")] });
    expect(queryByLabelText("Edit update")).not.toBeNull();
    expect(queryByLabelText("Delete update")).not.toBeNull();
  });
});

describe("IncidentUpdatesSection: deleting an update asks for confirmation", () => {
  beforeEach(() => {
    harness.reset();
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "me" } } }),
    });
    harness.hold([MANAGE]);
  });

  it("deletes the update only after the user confirms", async () => {
    const { getByLabelText, findByRole } = renderSection({
      updates: [update("someone")],
    });
    fireEvent.click(getByLabelText("Delete update"));
    expect(harness.calls).toHaveLength(0);
    fireEvent.click(await findByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(harness.calls).toEqual([
        {
          pluginId: "incident",
          procedure: "deleteUpdate",
          input: { id: "u1", incidentId: "inc-1" },
        },
      ]),
    );
  });

  it("keeps the update when the user cancels", async () => {
    const { getByLabelText, findByRole, queryByRole } = renderSection({
      updates: [update("someone")],
    });
    fireEvent.click(getByLabelText("Delete update"));
    fireEvent.click(await findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(queryByRole("button", { name: "Delete" })).toBeNull());
    expect(harness.calls).toHaveLength(0);
  });
});
