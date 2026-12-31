import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import type { FieldIssue } from "@checkstack/frontend-api";
import { cleanup, mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import { missingTeamName, rowProblems, rowsOf, valueOf } from "./group-teams.logic";
import { GroupTeamsField, TeamField } from "./TeamFields";

afterEach(() => cleanup());

const READ_TEAMS = `${authAccess.teams.read.pluginId}.${authAccess.teams.read.id}`;
const team = (id: string, name: string) => ({ id, name, memberCount: 1, isManager: false, systemCount: 0 });

const base = {
  id: "field",
  label: "Team",
  required: false,
  invalid: false,
  issues: [],
  schema: {},
  options: {},
  formValues: {},
  hostValues: {},
  secretNames: [],
};

function render(ui: React.ReactElement, rules = [READ_TEAMS]) {
  return renderPlugin({
    ui,
    as: userPersona({ rules }),
    apis: [mockApi(AuthApi, { getTeams: async () => [team("t-1", "Payments"), team("t-2", "Platform")] })],
  });
}

function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

describe("the team of a Backstage provider", () => {
  it("is picked by its name and stored as its id", async () => {
    const seen: Array<string | undefined> = [];
    const view = await render(<TeamField {...base} value={undefined} onChange={(next) => seen.push(next)} />);
    const box = await view.findByRole("combobox");
    await waitFor(() => expect(box.hasAttribute("disabled")).toBe(false));
    fireEvent.focus(view.getByRole("combobox"));
    fireEvent.click(await view.findByRole("option", { name: "Platform" }));
    expect(seen).toEqual(["t-2"]);
  });

  it("shows a stored text that is no team as not found, so it can be picked again", async () => {
    const view = await render(<TeamField {...base} value="Paymentz" onChange={() => {}} />);
    expect(await view.findByText("Team not found: Paymentz")).toBeTruthy();
  });

  it("never shows a bare id, and does not call a hidden team missing", () => {
    const id = "3f2b6c1e-0000-4000-8000-1234567890ab";
    expect(missingTeamName({ stored: id, seesAllTeams: true })).toBe("Team not found (it may be deleted)");
    expect(missingTeamName({ stored: id, seesAllTeams: false })).toBe("A team you cannot see");
  });
});

describe("the teams of Backstage groups", () => {
  it("keeps what is stored, stores finished lines only and writes groups in full", () => {
    const rows = rowsOf({ value: { "group:default/pay": "t-1" } });
    expect(valueOf({ rows })).toEqual({ "group:default/pay": "t-1" });
    expect(
      valueOf({ rows: [...rows, { key: "n", group: "infra", teamId: "t-2" }, { key: "o", group: "x", teamId: null }] }),
    ).toEqual({ "group:default/pay": "t-1", "group:default/infra": "t-2" });
    expect(valueOf({ rows: [] })).toBeUndefined();
  });

  it("names what a line still needs, and a group that is there twice", () => {
    expect(
      rowProblems({
        rows: [
          { key: "1", group: "pay", teamId: "t-1" },
          { key: "2", group: "group:default/pay", teamId: "t-2" },
          { key: "3", group: "", teamId: null },
        ],
      }),
    ).toEqual([
      {},
      { group: "This group is already in the list." },
      { group: "Enter a Backstage group.", team: "Choose a team." },
    ]);
  });

  it("blocks the save while a line is unfinished, then reports the group and its team", async () => {
    const reports: FieldIssue[][] = [];
    const values: unknown[] = [];
    const Host = () => {
      const [value, setValue] = useState<Record<string, string>>();
      return (
        <GroupTeamsField
          {...base}
          label="Teams of Backstage groups"
          invalid
          value={value}
          onChange={(next) => {
            values.push(next);
            setValue(next);
          }}
          reportIssues={reporter}
        />
      );
    };
    const reporter = (issues: readonly FieldIssue[]) => void reports.push([...issues]);
    const view = await render(<Host />);
    fireEvent.click(await view.findByRole("button", { name: "Add Backstage group" }));
    await waitFor(() => expect(reports.at(-1)?.[0]?.message).toBe("Enter a Backstage group."));
    typeInto(view.getByLabelText("Backstage group, line 1"), "payments");
    await waitFor(() => expect(reports.at(-1)?.[0]?.message).toBe("Choose a team."));
    const box = await view.findByRole("combobox", { name: "Checkstack team of payments" });
    fireEvent.focus(box);
    fireEvent.click(await view.findByRole("option", { name: "Payments" }));
    await waitFor(() => expect(reports.at(-1)).toEqual([]));
    expect(values.at(-1)).toEqual({ "group:default/payments": "t-1" });
    fireEvent.click(view.getByRole("button", { name: "Remove payments" }));
    expect(values.at(-1)).toBeUndefined();
  });
});
