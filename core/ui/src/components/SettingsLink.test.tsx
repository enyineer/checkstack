import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { defineSettingsPage, PUBLIC_GATE } from "@checkstack/common";
import {
  type AccessApi,
  accessApiRef,
  ApiProvider,
  ApiRegistryBuilder,
} from "@checkstack/frontend-api";
import { SettingsLink } from "./SettingsLink";

afterEach(() => cleanup());

const page = defineSettingsPage({
  pluginId: "secrets",
  icon: "KeyRound",
  id: "secrets",
  group: "organization",
  label: "Secrets",
  description: "One list for every plugin.",
  sections: [
    { id: "list", label: "Secrets", gate: PUBLIC_GATE },
    { id: "storage", label: "Storage", gate: PUBLIC_GATE },
  ],
});

function show({ allowed, section }: { allowed: boolean; section?: string }) {
  // The only access question the link asks.
  const access: Pick<AccessApi, "useGateAccess"> = {
    useGateAccess: () => ({ loading: false, allowed }),
  };
  const registry = new ApiRegistryBuilder()
    .register(accessApiRef, access as AccessApi)
    .build();
  return render(
    <ApiProvider registry={registry}>
      <MemoryRouter>
        <SettingsLink page={page} section={section} />
      </MemoryRouter>
    </ApiProvider>,
  );
}

describe("SettingsLink", () => {
  it("is a link with the page's own name", () => {
    const link = show({ allowed: true }).getByRole("link", { name: "Secrets" });
    expect(link.getAttribute("href")).toBe("/settings/secrets");
  });

  it("opens and names a section", () => {
    const link = show({ allowed: true, section: "storage" }).getByRole("link", { name: "Storage" });
    expect(link.getAttribute("href")).toBe("/settings/secrets/storage");
  });

  it("is plain text for a person who may not open the page", () => {
    const view = show({ allowed: false });
    expect(view.queryByRole("link")).toBeNull();
    expect(view.getByText("Secrets")).toBeTruthy();
  });
});
