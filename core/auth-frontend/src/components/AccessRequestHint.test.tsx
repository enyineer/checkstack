import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, render } from "@testing-library/react";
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

const { AccessRequestHint } = await import("./AccessRequestHint");

describe("AccessRequestHint (the line under an Access denied page)", () => {
  beforeEach(() => {
    cleanup();
    harness.reset();
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
    });
  });

  it("names the owning team's managers where the grants are readable", () => {
    harness.setQueryData({
      "auth.listObjectRelations": {
        teams: [{ teamId: "t1", teamName: "Payments", relation: "owner" }],
        isPublic: false,
      },
      "auth.getMyTeams": { teams: [] },
    });
    render(<AccessRequestHint resourceType="catalog.system" resourceId="s1" />);
    expect(document.body.textContent).toContain("Ask");
    expect(document.body.textContent).toContain("Payments");
    expect(document.body.textContent).toContain("for access.");
  });

  it("falls back to an administrator where no grants can be read", () => {
    harness.setQueryData({
      "auth.listObjectRelations": { teams: [], isPublic: false },
      "auth.getMyTeams": { teams: [] },
    });
    render(<AccessRequestHint resourceType="catalog.system" resourceId="s1" />);
    expect(document.body.textContent).toBe("Ask an administrator for access.");
  });
});
