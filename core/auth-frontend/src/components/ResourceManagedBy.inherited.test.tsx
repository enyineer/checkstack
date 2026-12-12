import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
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

const { ResourceManagedBy } = await import("./ResourceManagedBy");
const { MissingAccessNotice } = await import("./MissingAccessNotice");

const screen = () => within(document.body);

const inheritedFrom = {
  parentType: "catalog.system",
  parentIds: ["s1"],
  kind: "operational" as const,
};

function seed() {
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
  });
  harness.setQueryData({
    "auth.listObjectRelations": { teams: [], isPublic: true },
    "auth.listObjectRelationsBulk": {
      objects: [
        {
          objectId: "s1",
          isPublic: true,
          teams: [{ teamId: "t1", teamName: "Payments", relation: "responder" }],
        },
      ],
    },
    "auth.resolveResourceNames": { names: { s1: "Checkout" } },
  });
}

describe("inherited access on a child object", () => {
  beforeEach(() => {
    cleanup();
    harness.reset();
    seed();
  });

  it("names the system, the team and the role the access comes through", () => {
    render(
      <ResourceManagedBy
        resourceType="incident.incident"
        resourceId="i1"
        inheritedFrom={inheritedFrom}
      />,
    );
    expect(document.body.textContent).toContain(
      "via System Checkout (Payments, Responder)",
    );
  });

  it("tells a viewer who to ask, through the system's teams", () => {
    harness.setQueryData({
      "auth.listObjectRelations": { teams: [], isPublic: true },
      "auth.listObjectRelationsBulk": {
        objects: [
          {
            objectId: "s1",
            isPublic: true,
            teams: [{ teamId: "t2", teamName: "Platform", relation: "editor" }],
          },
        ],
      },
      "auth.resolveResourceNames": { names: { s1: "Checkout" } },
    });
    render(
      <MissingAccessNotice
        subject="this incident"
        action="edit"
        resourceType="incident.incident"
        resourceId="i1"
        inheritedFrom={inheritedFrom}
      />,
    );
    const notice = screen().getByTestId("missing-access-notice");
    expect(notice.textContent).toContain("Platform");
  });
});
