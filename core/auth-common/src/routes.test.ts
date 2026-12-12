import { describe, expect, it } from "bun:test";
import { authSettingsRedirect, signInPathReturningTo } from "./routes";

describe("signInPathReturningTo", () => {
  it("builds the sign-in path with an encoded returnTo", () => {
    expect(signInPathReturningTo({ returnPath: "/dashboards/a b" })).toBe(
      "/auth/login?returnTo=%2Fdashboards%2Fa+b",
    );
  });
});

describe("authSettingsRedirect", () => {
  const to = (query: string) =>
    authSettingsRedirect({ search: new URLSearchParams(query) });

  it("maps the people tabs to Teams and access sections", () => {
    expect(to("tab=users")).toBe("/settings/access/users");
    expect(to("tab=roles")).toBe("/settings/access/roles");
    expect(to("tab=applications")).toBe("/settings/access/applications");
  });

  it("maps strategies and MCP to the Sign-in page", () => {
    expect(to("tab=strategies")).toBe("/settings/sign-in/strategies");
    expect(to("tab=mcp")).toBe("/settings/sign-in/mcp");
  });

  it("opens Teams and access without (or with an unknown) tab", () => {
    expect(to("")).toBe("/settings/access");
    expect(to("tab=nope")).toBe("/settings/access");
  });

  it("keeps the other query params", () => {
    expect(to("tab=users&action=create")).toBe(
      "/settings/access/users?action=create",
    );
  });
});
