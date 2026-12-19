import "@checkstack/test-utils-frontend/setup";
import {
  expectEmpty,
  expectPresent,
} from "./access/test-dom";
import { afterAll, beforeEach, describe, it, mock } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";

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

const { ExplainAccessLink } = await import("./ExplainAccessLink");

const screen = () => within(document.body);

describe("ExplainAccessLink", () => {
  beforeEach(() => harness.reset());

  it("renders nothing for a visitor who is not signed in", () => {
    harness.setApi("auth.api", { useSession: () => ({ data: null, isPending: false }) });
    const { container } = render(
      <ExplainAccessLink target={{ capabilityId: "incident.respond" }} />,
    );
    expectEmpty(container);
  });

  it("opens a dialog with the verdict, the blocker and the cheapest fix", () => {
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
    });
    harness.setQueryData({
      "auth.explainAccess": {
        allowed: false,
        summary: "You cannot respond to incidents.",
        sources: [],
        blockers: [
          { kind: "missing-rule", label: "No role grants it", detail: "None of your roles include it." },
        ],
        missing: {
          cheapestFix: "Ask an admin to give you Responder.",
          options: [{ label: "Ask an admin to give you Responder.", detail: "Role." }],
        },
      },
    });
    render(
      <ExplainAccessLink
        target={{ capabilityId: "incident.respond" }}
        subject="Respond to incidents"
      />,
    );
    fireEvent.click(screen().getByRole("button", { name: /Why can't I\?/ }));
    expectPresent(screen().getByText("Denied"));
    expectPresent(screen().getByText("You cannot respond to incidents."));
    expectPresent(screen().getByText("No role grants it."));
    expectPresent(screen().getByText("Ask an admin to give you Responder."));
    expectPresent(screen().getByText('Hold the capability "Respond to incidents"'));
  });
});
