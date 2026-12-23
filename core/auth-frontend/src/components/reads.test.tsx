import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { AuthApi } from "@checkstack/auth-common";
import { ApiTokensPage } from "./api-tokens/ApiTokensPage";
import { YourTeamsCard } from "./YourTeamsCard";
import { MySessionsCard } from "./sessions/MySessionsCard";
import { LinkRequestsTab } from "./LinkRequestsTab";

/**
 * No false all-clear on the auth surfaces: a failed read is an error, never
 * the empty state ("No API tokens yet", "You are not in any team yet", "not
 * signed in to any browser", "No identity changes recorded yet"), and a caller
 * who may not call the procedure gets no list and no call.
 */

afterEach(() => cleanup());

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const callsOf = ({
  calls,
  procedure,
}: {
  calls: { pluginId: string; procedure: string }[];
  procedure: string;
}) =>
  calls.filter(
    (call) => call.pluginId === AuthApi.pluginId && call.procedure === procedure,
  ).length;

describe("API tokens page", () => {
  it("shows a failed token list as an error, never 'No API tokens yet'", async () => {
    const view = await renderPlugin({
      ui: <ApiTokensPage />,
      apis: [mockApi(AuthApi, { listPersonalAccessTokens: backendDown })],
    });
    expect(await view.findByText("Could not load your API tokens.")).toBeTruthy();
    expect(view.queryByText("No API tokens yet")).toBeNull();
  });

  it("shows 'No API tokens yet' for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <ApiTokensPage />,
      apis: [mockApi(AuthApi, { listPersonalAccessTokens: async () => ({ tokens: [] }) })],
    });
    expect(await view.findByText("No API tokens yet")).toBeTruthy();
  });

  it("never lists or calls for a guest", async () => {
    const view = await renderPlugin({
      ui: <ApiTokensPage />,
      as: guestPersona(),
      apis: [mockApi(AuthApi, { listPersonalAccessTokens: async () => ({ tokens: [] }) })],
    });
    await settle();
    expect(view.queryByText("No API tokens yet")).toBeNull();
    expect(callsOf({ calls: view.calls, procedure: "listPersonalAccessTokens" })).toBe(0);
  });
});

describe("Your teams card", () => {
  it("shows a failed read as an error, never 'not in any team'", async () => {
    const view = await renderPlugin({
      ui: <YourTeamsCard />,
      apis: [mockApi(AuthApi, { getMyTeams: backendDown })],
    });
    expect(await view.findByText("Could not load your teams.")).toBeTruthy();
    expect(view.queryByText(/You are not in any team yet/)).toBeNull();
  });

  it("says 'not in any team' only for a ready empty read", async () => {
    const view = await renderPlugin({
      ui: <YourTeamsCard />,
      apis: [
        mockApi(AuthApi, {
          getMyTeams: async () => ({ teams: [], managedTeams: [] }),
        }),
      ],
    });
    expect(await view.findByText(/You are not in any team yet/)).toBeTruthy();
  });

  it("never claims or calls for a guest", async () => {
    const view = await renderPlugin({
      ui: <YourTeamsCard />,
      as: guestPersona(),
      apis: [
        mockApi(AuthApi, {
          getMyTeams: async () => ({ teams: [], managedTeams: [] }),
        }),
      ],
    });
    await settle();
    expect(view.queryByText(/You are not in any team yet/)).toBeNull();
    expect(callsOf({ calls: view.calls, procedure: "getMyTeams" })).toBe(0);
  });
});

describe("Sessions card", () => {
  it("shows a failed read as an error, never 'not signed in to any browser'", async () => {
    const view = await renderPlugin({
      ui: <MySessionsCard />,
      apis: [mockApi(AuthApi, { listMySessions: backendDown })],
    });
    expect(await view.findByText("Could not load the sessions.")).toBeTruthy();
    expect(view.queryByText(/not signed in to any browser/)).toBeNull();
  });

  it("never calls for a guest", async () => {
    const view = await renderPlugin({
      ui: <MySessionsCard />,
      as: guestPersona(),
      apis: [mockApi(AuthApi, { listMySessions: async () => ({ sessions: [] }) })],
    });
    await settle();
    expect(view.queryByText(/not signed in to any browser/)).toBeNull();
    expect(callsOf({ calls: view.calls, procedure: "listMySessions" })).toBe(0);
  });
});

describe("Link requests tab", () => {
  it("shows failed reads as errors, never 'No identity changes recorded yet'", async () => {
    const view = await renderPlugin({
      ui: <LinkRequestsTab />,
      apis: [
        mockApi(AuthApi, {
          listAccountLinkRequests: backendDown,
          getIdentityAuditLog: backendDown,
        }),
      ],
    });
    expect(await view.findByText("Could not load the link requests.")).toBeTruthy();
    expect(
      await view.findByText("Could not load the identity audit log."),
    ).toBeTruthy();
    expect(view.queryByText("No identity changes recorded yet.")).toBeNull();
    expect(view.queryByText(/No pending link requests/)).toBeNull();
  });

  it("never lists or calls for a caller without the user-management rule", async () => {
    const view = await renderPlugin({
      ui: <LinkRequestsTab />,
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(AuthApi, {
          listAccountLinkRequests: async () => ({ requests: [] }),
          getIdentityAuditLog: async () => ({ events: [] }),
        }),
      ],
    });
    await settle();
    expect(view.queryByText("No identity changes recorded yet.")).toBeNull();
    expect(callsOf({ calls: view.calls, procedure: "listAccountLinkRequests" })).toBe(0);
    expect(callsOf({ calls: view.calls, procedure: "getIdentityAuditLog" })).toBe(0);
  });
});
