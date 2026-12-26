import { testPluginMetadata } from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { SignInMethodSlot, type SignInMethodContext } from "@checkstack/auth-common";
import { ActiveMethodView } from "./LoginPage";
import { SocialProviderButton } from "./SocialProviderButton";

afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
});

const strategy = {
  id: "acme.passkey",
  label: "Passkey",
  kind: "external",
  requiresManualRegistration: false,
  supportsConnect: false,
  clientFlow: { type: "custom", slot: "acme.passkey-flow", target: "/t" },
} as unknown as Parameters<typeof ActiveMethodView>[0]["strategy"];

describe("sign-in method rendering", () => {
  it("renders a custom flow through SignInMethodSlot, keyed by the strategy's slot id", () => {
    const seen: SignInMethodContext[] = [];
    const ext = extensionScope({ plugin: { pluginId: "acme" } });
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "acme" }),
        extensions: [
          ext.slot(SignInMethodSlot, {
            id: "passkey",
            component: (context: SignInMethodContext) => {
              seen.push(context);
              return <div>passkey body</div>;
            },
          }),
        ],
      }),
    );
    render(
      <MemoryRouter>
        <ActiveMethodView
          strategy={strategy}
          formValues={{}}
          setFormValues={() => {}}
          loading={false}
          onSubmit={() => {}}
          onBack={() => {}}
          returnPath="/"
        />
      </MemoryRouter>,
    );
    expect(within(document.body).getByText("passkey body")).toBeTruthy();
    expect(seen[0]?.slotId).toBe("acme.passkey-flow");
    expect(seen[0]?.strategyId).toBe("acme.passkey");
    expect(seen[0]?.target).toBe("/t");
  });

  it("shows a method with an unknown flow as a visible, disabled row", () => {
    render(
      <SocialProviderButton
        label="Device code"
        unavailable
        onClick={() => {}}
      />,
    );
    const button = within(document.body).getByRole("button");
    expect(button.textContent).toContain(
      "Device code (not available in this app)",
    );
    expect(button.hasAttribute("disabled")).toBe(true);
  });

  it("shows a plugin-supplied logo on a sign-in button", () => {
    const { container } = render(
      <SocialProviderButton
        label="Okta"
        icon={{ url: "https://cdn.example.com/okta.png" }}
        onClick={() => {}}
      />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "https://cdn.example.com/okta.png",
    );
  });
});
