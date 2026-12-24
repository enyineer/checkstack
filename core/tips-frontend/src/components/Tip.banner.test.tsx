import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, render } from "@testing-library/react";

const dismissed = new Set<string>();
mock.module("../hooks/useTipState", () => ({
  useTipState: ({ id }: { id: string }) => ({
    tipId: `demo.${id}`,
    isDismissed: dismissed.has(id),
    isLoading: false,
    dismiss: () => {},
    reset: () => {},
  }),
}));

const { TipBanner } = await import("./TipBanner");
const { Tip } = await import("./Tip");
const plugin = { pluginId: "demo" };

const page = (withBanner: boolean) => (
  <>
    {withBanner && <TipBanner plugin={plugin} id="intro" gate={{ open: "test" }} title="Welcome" />}
    <Tip plugin={plugin} id="create" gate={{ open: "test" }} title="Create one">
      <button type="button">New</button>
    </Tip>
  </>
);

afterEach(() => {
  cleanup();
  dismissed.clear();
});

/** BC-70: a banner and a light bulb explained the same page at the same time. */
describe("one tip at a time", () => {
  const bulb = { name: "Show tip: Create one" };

  it("keeps the light bulb away while a banner shows, and brings it back after", () => {
    const view = render(page(true));
    expect(view.getByText("Welcome")).toBeDefined();
    expect(view.getByRole("button", { name: "New" })).toBeDefined();
    expect(view.queryByRole("button", bulb)).toBeNull();
    view.rerender(page(false));
    expect(view.getByRole("button", bulb)).toBeDefined();
  });

  it("a dismissed banner does not keep it away", () => {
    dismissed.add("intro");
    expect(render(page(true)).getByRole("button", bulb)).toBeDefined();
  });
});
