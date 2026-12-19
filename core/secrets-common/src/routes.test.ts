import { describe, expect, it } from "bun:test";
import { resolveRoute } from "@checkstack/common";
import { secretsRoutes } from "./routes";

describe("secretsRoutes", () => {
  it("mounts the list and the detail page under /settings/secrets", () => {
    expect(resolveRoute(secretsRoutes.routes.home)).toBe("/settings/secrets");
    expect(
      resolveRoute(secretsRoutes.routes.detail, { name: "jira_token" }),
    ).toBe("/settings/secrets/jira_token");
  });

  it("places the detail page under the list (breadcrumb parent)", () => {
    expect(secretsRoutes.routes.detail.ia).toEqual({
      parentRoute: "secrets.home",
      label: "Secret",
    });
  });

  it("mounts the storage backend setup page below the list", () => {
    expect(resolveRoute(secretsRoutes.routes.backendSetup)).toBe(
      "/settings/secrets/backend/setup",
    );
    expect(secretsRoutes.routes.backendSetup.ia).toEqual({
      parentRoute: "secrets.home",
      label: "Storage backend",
    });
  });
});
