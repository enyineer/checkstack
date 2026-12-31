import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { authAccess } from "@checkstack/auth-common";
import {
  expectDisabled,
  expectEnabled,
  expectPresent,
} from "./access/test-dom";
import { TEST_CATALOG, makeRole } from "./access/catalog.fixture";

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

const { AccessCheckerPanel } = await import("./access/AccessCheckerPanel");

const screen = () => within(document.body);
const READ_ROLES = `${authAccess.roles.read.pluginId}.${authAccess.roles.read.id}`;

function renderPanel({ search = "" }: { search?: string } = {}) {
  harness.hold([READ_ROLES]);
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
  });
  harness.setQueryData({
    "auth.getCapabilities": TEST_CATALOG,
    "auth.explainAccess": {
      allowed: true,
      summary: "Guests can view incidents.",
      sources: [{ kind: "role", label: "Role Anonymous", detail: "The guest role holds it." }],
      blockers: [{ kind: "private", label: "Private systems", detail: "Private systems stay hidden." }],
    },
  });
  return render(
    <MemoryRouter initialEntries={[`/settings/access/checker${search}`]}>
      <AccessCheckerPanel
        roles={[makeRole({ id: "anonymous", name: "Anonymous", kind: "anonymous" })]}
        canReadRoles
      />
    </MemoryRouter>,
  );
}

describe("AccessCheckerPanel", () => {
  beforeEach(() => harness.reset());

  it("only offers principals the caller may ask about (roles.read alone: roles and guests)", () => {
    renderPanel();
    const group = screen().getByRole("radiogroup", { name: "Who" });
    const labels = within(group)
      .getAllByRole("radio")
      .map((button) => button.textContent);
    expect(labels).toEqual(["Role", "Visitor"]);
  });

  it("does not run until the question is complete, and says what is missing", () => {
    renderPanel();
    expectDisabled(screen().getByRole("button", { name: "Check access" }));
    expectPresent(screen().getByText("Choose a role and what they want to do."));
  });

  it("asks in the words of a person, not of the access engine", () => {
    renderPanel();
    expectPresent(screen().getByRole("radio", { name: "Do something in general" }));
    expectPresent(screen().getByRole("radio", { name: "Change a specific item" }));
    expect(document.body.textContent).not.toMatch(/capabilit|principal|object|resource/i);
  });

  it("answers a prefilled question with sources and blockers", async () => {
    renderPanel({ search: "?principal=guest&capability=incident.view" });
    const check = screen().getByRole("button", { name: "Check access" });
    expectEnabled(check);
    fireEvent.click(check);
    expectPresent(await screen().findByText("Allowed"));
    expectPresent(screen().getByText("Guests can view incidents."));
    expectPresent(screen().getByText("Role Anonymous."));
    expectPresent(screen().getByText("Private systems."));
  });
});
