import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, renderPlugin } from "@checkstack/test-utils-frontend";
import type { SecretListItem } from "@checkstack/secrets-common";
import { SecretsTable } from "./SecretsTable";

afterEach(() => cleanup());

const secret: SecretListItem = {
  id: "s1",
  name: "jira_token",
  description: "Token for Jira",
  hasValue: true,
  backend: "local",
  createdBy: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  rotateEveryDays: 30,
  rotatedAt: null,
  rotationStatus: "overdue",
  nextRotationAt: null,
};

const render = ({
  writable,
  canManage = true,
}: {
  writable: boolean;
  canManage?: boolean;
}) =>
  renderPlugin({
    ui: (
      <SecretsTable
        secrets={[secret]}
        view={{
          ariaLabel: "Which secrets to show",
          options: [{ value: "all", label: "All", count: 1 }],
          value: "all",
          onValueChange: () => {},
        }}
        narrowed={false}
        emptyState={<p>No secrets yet</p>}
        grouped={new Map()}
        inaccessibleSources={[]}
        usageLoading={false}
        writable={writable}
        canManage={() => canManage}
        ownership={() => undefined}
        showOwner={false}
        actions={{
          onReplace: () => {},
          onMarkReplaced: () => {},
          onEditSchedule: () => {},
          onDelete: () => {},
        }}
      />
    ),
  });

describe("SecretsTable", () => {
  it("says whether a new value is due, how often, and when it was last replaced", async () => {
    const view = await render({ writable: true });
    expect(view.getAllByText("Overdue").length).toBeGreaterThan(0);
    expect(view.getAllByText("Never").length).toBeGreaterThan(0);
    expect(view.getAllByText(/Replace every 30 days/).length).toBeGreaterThan(0);
  });

  it("offers Replace value, with the schedule and Delete behind the more menu", async () => {
    const view = await render({ writable: true });
    expect(view.queryAllByLabelText("Replace value jira_token").length).toBeGreaterThan(0);
    expect(view.queryByRole("menuitem", { name: "Delete" })).toBeNull();
    act(() => view.getAllByLabelText("More actions for jira_token")[0]?.click());
    expect(view.queryByRole("menuitem", { name: "Replacement schedule" })).not.toBeNull();
    expect(view.queryByRole("menuitem", { name: "Delete" })).not.toBeNull();
  });

  it("offers Mark as replaced and no Delete when values live in an external store", async () => {
    const view = await render({ writable: false });
    expect(view.queryAllByLabelText("Mark as replaced jira_token").length).toBeGreaterThan(0);
    act(() => view.getAllByLabelText("More actions for jira_token")[0]?.click());
    expect(view.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  });

  it("offers no action on a secret the caller may not manage", async () => {
    const view = await render({ writable: true, canManage: false });
    expect(view.queryAllByLabelText("Replace value jira_token")).toHaveLength(0);
    expect(view.queryAllByLabelText("More actions for jira_token")).toHaveLength(0);
  });
});
