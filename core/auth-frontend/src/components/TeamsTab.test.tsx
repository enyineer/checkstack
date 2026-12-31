import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness, typeInto } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, getShellScrollElement, PageLayout, ToastProvider } from "@checkstack/ui";
import { expectPresent } from "./access/test-dom";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { TeamsTab } = await import("./TeamsTab");

const screen = () => within(document.body);

describe("TeamsTab", () => {
  beforeEach(() => harness.reset());

  it("shows how many systems each team looks after, next to its members", () => {
    harness.setQueryData({
      "auth.getTeams": [
        { id: "t1", name: "Payments", memberCount: 4, systemCount: 3, isManager: false },
        { id: "t2", name: "Web", memberCount: 1, systemCount: 1, isManager: false },
        { id: "t3", name: "Newcomers", memberCount: 2, systemCount: 0, isManager: false },
      ],
    });
    render(
      <MemoryRouter>
        <ToastProvider>
<ConfirmProvider>
          <TeamsTab canReadTeams canManageTeams={false} onDataChange={async () => {}} />
        </ConfirmProvider>
</ToastProvider>
      </MemoryRouter>,
    );
    expect(screen().getAllByText("Systems").length).toBeGreaterThan(0);
    // Counts with the right plural, in the table (and its mobile twin).
    expect(screen().getAllByText("3").length).toBeGreaterThan(0);
    expect(screen().getAllByText("systems").length).toBeGreaterThan(0);
    expect(screen().getAllByText("system").length).toBeGreaterThan(0);
    expectPresent(screen().getAllByText("Newcomers")[0]!);
    expect(screen().getAllByText("0").length).toBeGreaterThan(0);
  });

  it("starts a team at its top when it is opened from far down the list", async () => {
    harness.setQueryData({
      "auth.getTeams": [
        { id: "t1", name: "Payments", memberCount: 4, systemCount: 3, isManager: false },
      ],
    });
    render(
      <MemoryRouter>
        <ToastProvider>
          <ConfirmProvider>
            <TeamsTab canReadTeams canManageTeams={false} onDataChange={async () => {}} />
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
    const scroller = getShellScrollElement();
    scroller.scrollTop = 500;
    expect(scroller.scrollTop).toBe(500);
    fireEvent.click(screen().getAllByRole("link", { name: "Payments" })[0]!);
    await waitFor(() => expect(scroller.scrollTop).toBe(0));
  });

  it("opens a team from its name and keeps edit and delete off for a plain member", () => {
    harness.setQueryData({
      "auth.getTeams": [
        {
          id: "t1",
          name: "Payments",
          description: "Cards and refunds",
          memberCount: 4,
          systemCount: 3,
          isManager: false,
        },
      ],
    });
    render(
      <MemoryRouter>
        <ToastProvider>
          <ConfirmProvider>
            <TeamsTab canReadTeams canManageTeams={false} onDataChange={async () => {}} />
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(
      screen().getAllByRole("link", { name: "Payments" })[0]?.getAttribute("href"),
    ).toBe("/?team=t1");
    const edit = screen().getAllByRole("button", { name: "Edit Payments" })[0]!;
    expect((edit as HTMLButtonElement).disabled).toBe(true);
    expect(edit.getAttribute("title")).toBe("You can only edit teams you manage");
    expect(screen().queryByRole("button", { name: "New team" })).toBeNull();
  });

  it("puts New team in the page header and names the team and who loses what on delete", async () => {
    harness.setQueryData({
      "auth.getTeams": [
        { id: "t1", name: "Payments", memberCount: 5, systemCount: 3, isManager: false },
      ],
    });
    render(
      <MemoryRouter>
        <ToastProvider>
          <ConfirmProvider>
            <PageLayout title="Teams">
              <TeamsTab canReadTeams canManageTeams onDataChange={async () => {}} />
            </PageLayout>
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen().getAllByRole("button", { name: "New team" })).toHaveLength(1);
    fireEvent.click(screen().getByRole("button", { name: "More actions for Payments" }));
    fireEvent.click(screen().getByRole("menuitem", { name: "Delete" }));
    expectPresent(await screen().findByText("Delete Payments?"));
    expect(screen().getByRole("dialog").textContent).toContain(
      "Its 5 members lose the access this team gives them.",
    );
    expect(harness.calls).toHaveLength(0);
    fireEvent.click(screen().getByRole("button", { name: "Delete team" }));
    await waitFor(() => expect(harness.calls).toHaveLength(1));
  });

  // Regression (fin/14): "Save changes" was offered before anything changed.
  it("saves an edited team only once something changed", async () => {
    harness.setQueryData({
      "auth.getTeams": [
        { id: "t1", name: "Payments", description: "Pays", memberCount: 1, systemCount: 0, isManager: true },
      ],
    });
    render(
      <MemoryRouter>
        <ToastProvider>
          <ConfirmProvider>
            <TeamsTab canReadTeams canManageTeams onDataChange={async () => {}} />
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen().getAllByRole("button", { name: "Edit Payments" })[0]!);
    const idle = await screen().findByRole("button", { name: "No changes" });
    expect((idle as HTMLButtonElement).disabled).toBe(true);
    const name = screen().getByLabelText(/^Name/);
    fireEvent.change(name, { target: { value: "Payments and refunds" } });
    fireEvent.keyUp(name);
    // An emptied description is cleared, not left as it was.
    typeInto({ element: screen().getByLabelText(/^Description/), value: "" });
    fireEvent.click(await screen().findByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    expect(harness.calls[0]?.input).toMatchObject({ name: "Payments and refunds", description: null });
  });
});
