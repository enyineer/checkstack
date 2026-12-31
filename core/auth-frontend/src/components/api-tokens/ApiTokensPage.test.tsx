import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import { expectPresent } from "../access/test-dom";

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
afterEach(() => cleanup());

const screen = () => within(document.body);
const click = (name: string | RegExp) =>
  fireEvent.click(screen().getByRole("button", { name }));
const show = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <ToastProvider>
        <ConfirmProvider>
          {ui}
        </ConfirmProvider>
      </ToastProvider>
    </MemoryRouter>,
  );

const { ApiTokensPage } = await import("./ApiTokensPage");

const day = 86_400_000;
const token = {
  id: "t1",
  name: "Deploy pipeline",
  prefix: "ckp_ab12",
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + 60 * day),
  lastUsedAt: null,
  revokedAt: null,
  status: "active",
};

describe("ApiTokensPage", () => {
  beforeEach(() => harness.reset());

  it("lists tokens in the shared table, with the revoke action in every layout", async () => {
    harness.setQueryData({ "auth.listPersonalAccessTokens": { tokens: [token] } });
    show(<ApiTokensPage />);
    // The table writes its own headings, so "Expires" sits over its values.
    expectPresent(screen().getByRole("columnheader", { name: /Expires/ }));
    expect(screen().getAllByRole("button", { name: "New token" })).toHaveLength(1);
    fireEvent.click(screen().getAllByRole("button", { name: "Revoke Deploy pipeline" })[0]!);
    expectPresent(await screen().findByText("Revoke Deploy pipeline?"));
    expect(harness.calls).toHaveLength(0);
  });

  it("marks the name as required and says so when it is empty", async () => {
    harness.setQueryData({ "auth.listPersonalAccessTokens": { tokens: [token] } });
    show(<ApiTokensPage />);
    click("New token");
    const name = await screen().findByLabelText(/^Name/);
    expect(name.closest("form")?.textContent).toContain("Name*");
    fireEvent.submit(name.closest("form")!);
    expectPresent(await screen().findByText("Enter a name."));
    expect(harness.calls).toHaveLength(0);
    // React reads the value of a controlled input after the key goes up here.
    act(() => name.focus());
    fireEvent.change(name, { target: { value: "CI" } });
    fireEvent.keyUp(name);
    fireEvent.submit(name.closest("form")!);
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    expect(harness.calls[0]).toMatchObject({ input: { name: "CI" } });
  });
});
