import { describe, expect, it } from "bun:test";
import { resolveRoute } from "@checkstack/common";
import { secretsRoutes } from "./routes";

describe("secretsRoutes", () => {
  it("mounts the list and the detail page under /settings/secrets", () => {
    expect(resolveRoute(secretsRoutes.routes.home)).toBe("/settings/secrets");
    expect(
      resolveRoute(secretsRoutes.routes.detail, { name: "jira_token" }),
    ).toBe("/settings/secrets/secret/jira_token");
  });

  it("opens a secret that is named like a section of the page", () => {
    for (const name of ["list", "storage"]) {
      expect(resolveRoute(secretsRoutes.routes.detail, { name })).toBe(
        `/settings/secrets/secret/${name}`,
      );
    }
  });

  it("keeps the old address of a secret", () => {
    expect(secretsRoutes.routes.detail.legacy).toContain("/settings/secrets/:name");
  });

  it("places the detail page under the list (breadcrumb parent)", () => {
    expect(secretsRoutes.routes.detail.ia).toEqual({
      parentRoute: "secrets.home",
      label: "Secret",
    });
  });

  it("mounts the page that says where secrets are kept below the list", () => {
    expect(resolveRoute(secretsRoutes.routes.backendSetup)).toBe(
      "/settings/secrets/backend/setup",
    );
    expect(secretsRoutes.routes.backendSetup.ia).toEqual({
      parentRoute: "secrets.home",
      label: "Where secrets are kept",
    });
  });
});
