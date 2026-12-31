import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { cleanup, mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import { catalogAccess } from "@checkstack/catalog-common";
import { BackstageApi, type LinkReview } from "@checkstack/backstage-common";
import { BackstageLinksSection } from "./BackstageLinksSection";

afterEach(() => cleanup());

const MANAGE = `${catalogAccess.system.manage.pluginId}.${catalogAccess.system.manage.id}`;
const link = (name: string) => ({
  entityRef: `component:default/${name}`,
  systemId: `s-${name}`,
  systemName: `System ${name}`,
  provenance: "annotation" as const,
  location: "catalog-info.yaml in acme/shop",
  ignored: false,
});
const full: LinkReview = {
  claims: [{ ...link("pay"), sourceUrl: "https://github.com/acme/shop/catalog-info.yaml" }],
  suggestions: [{ entityRef: "component:default/shop", systemId: "s2", systemName: "Shop", reason: "similar-name" }],
  ignored: [
    { ...link("cart"), ignored: true, ignoredBy: "c0ffee00-id", ignoredByName: "Alice Doe" },
    { ...link("mail"), ignored: true, ignoredBy: "deadbeef-id" },
  ],
};

const render = (review: LinkReview) =>
  renderPlugin({
    ui: <BackstageLinksSection />,
    as: userPersona({ rules: [MANAGE] }),
    apis: [
      mockApi(BackstageApi, {
        listLinkReview: async () => review,
        rejectEntityLink: async () => ({ ignored: true }),
      }),
    ],
  });

describe("Backstage links", () => {
  it("lists a link by names and rejects it from the row", async () => {
    const view = await render(full);
    expect((await view.findAllByText("System pay")).length).toBeGreaterThan(0);
    expect(view.getAllByRole("link", { name: "catalog-info.yaml in acme/shop" }).length).toBeGreaterThan(0);
    fireEvent.click(view.getAllByRole("button", { name: /^Reject link/ })[0]!);
    await waitFor(() =>
      expect(view.calls.filter((call) => call.procedure === "rejectEntityLink").map((call) => call.input)).toEqual([
        { entityRef: "component:default/pay", systemId: "s-pay" },
      ]),
    );
  });

  it("names who rejected a link and never shows an id", async () => {
    const view = await render(full);
    fireEvent.click(await view.findByRole("radio", { name: /Rejected/ }));
    expect((await view.findAllByText("Alice Doe")).length).toBeGreaterThan(0);
    expect(view.getAllByText("A deleted account").length).toBeGreaterThan(0);
    expect(view.container.textContent).not.toContain("deadbeef");
  });

  it("explains an empty review and who can connect Backstage", async () => {
    const view = await render({ claims: [], suggestions: [], ignored: [] });
    expect(await view.findByText(/No Backstage component is linked to a system you can see\./)).toBeTruthy();
    expect(view.getByText(/Ask an administrator/)).toBeTruthy();
  });
});
