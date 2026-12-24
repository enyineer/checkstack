import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { StrategiesTab } from "./StrategiesTab";
import { expectPresent } from "./access/test-dom";
import type { AuthStrategy } from "../api";

const screen = () => within(document.body);

const strategy = (overrides: Partial<AuthStrategy> & Pick<AuthStrategy, "id" | "label">): AuthStrategy => ({
  kind: "external",
  enabled: false,
  configured: true,
  configVersion: 1,
  configSchema: { properties: { url: { type: "string" } } },
  userCount: 0,
  storedSecretFields: [],
  setupUrls: [],
  testable: false,
  ...overrides,
});

const renderTab = ({
  strategies,
  canManageStrategies = true,
}: {
  strategies: AuthStrategy[];
  canManageStrategies?: boolean;
}) =>
  render(
    <MemoryRouter>
      <StrategiesTab strategies={strategies} canManageStrategies={canManageStrategies} />
    </MemoryRouter>,
  );

describe("StrategiesTab", () => {
  it("lists each method with its badge, user count and a link to its own setup page", () => {
    renderTab({
      strategies: [
        strategy({ id: "credential", label: "Email & password", enabled: true, configSchema: {}, userCount: 12 }),
        strategy({ id: "ldap", label: "LDAP", configured: false }),
        strategy({ id: "github", label: "GitHub" }),
      ],
    });
    const credential = screen().getByTestId("sign-in-method-credential");
    expectPresent(within(credential).getByText("On"));
    expectPresent(within(credential).getByText("12 users"));
    expect(within(credential).getByRole("link", { name: "Edit Email & password" }).getAttribute("href")).toBe(
      "/settings/sign-in/strategy/credential",
    );

    const ldap = screen().getByTestId("sign-in-method-ldap");
    expectPresent(within(ldap).getByText("Not set up"));
    expectPresent(within(ldap).getByText("No users yet"));
    expectPresent(within(ldap).getByRole("link", { name: "Set up LDAP" }));

    const github = screen().getByTestId("sign-in-method-github");
    expectPresent(within(github).getByText("Off"));
    expectPresent(within(github).getByRole("link", { name: "Edit GitHub" }));
  });

  it("renders no form fields: setup happens on the method's own page", () => {
    renderTab({ strategies: [strategy({ id: "ldap", label: "LDAP" })] });
    expect(document.querySelectorAll("input, textarea, [role=switch]")).toHaveLength(0);
  });

  it("warns that nobody can sign in when no method is on", () => {
    renderTab({ strategies: [strategy({ id: "ldap", label: "LDAP" })] });
    expectPresent(screen().getByText("No sign-in method is on"));
  });

  it("offers no links to someone who cannot manage sign-in", () => {
    renderTab({ strategies: [strategy({ id: "ldap", label: "LDAP", enabled: true })], canManageStrategies: false });
    expect(screen().queryByRole("link")).toBeNull();
    expectPresent(screen().getByText("You cannot change the sign-in methods."));
  });
});
