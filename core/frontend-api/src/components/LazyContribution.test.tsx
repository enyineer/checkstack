import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { act, render } from "@testing-library/react";
import { createSlotExtension } from "../plugin";
import { HomeSectionSlot } from "../slots";
import { ExtensionComponent } from "./ExtensionSlot";
import {
  ContributionFallbackContext,
  getLazyContribution,
} from "./LazyContribution";

function loaderFor({ text }: { text: string }) {
  return () =>
    Promise.resolve({
      default: function Page() {
        return <p>{text}</p>;
      },
    });
}

describe("getLazyContribution", () => {
  it("returns the same component for the same id and loader", () => {
    const load = loaderFor({ text: "same" });
    expect(getLazyContribution({ id: "/same", load })).toBe(
      getLazyContribution({ id: "/same", load }),
    );
  });

  it("shares one component across ids that pass the same loader, so moving between their routes keeps the page mounted", () => {
    const load = loaderFor({ text: "shared page" });
    const list = getLazyContribution({ id: "/runs", load });
    const selected = getLazyContribution({ id: "/runs/:runId", load });
    expect(selected).toBe(list);
    // A different loader under another id is still its own component.
    expect(
      getLazyContribution({ id: "/other", load: loaderFor({ text: "x" }) }),
    ).not.toBe(list);
  });

  it("loads the new code when a reinstalled plugin registers a new loader under the same id", async () => {
    const First = getLazyContribution({
      id: "/widget",
      load: loaderFor({ text: "Version one" }),
    });
    const first = render(<First />);
    expect(await first.findByText("Version one")).toBeDefined();
    first.unmount();

    const Second = getLazyContribution({
      id: "/widget",
      load: loaderFor({ text: "Version two" }),
    });
    expect(Second).not.toBe(First);
    const second = render(<Second />);
    expect(await second.findByText("Version two")).toBeDefined();
    second.unmount();
  });
});

describe("the host's fallback while a lazy contribution loads", () => {
  it("shows the provided fallback in place of the chunk, then the page", async () => {
    let release: (module: { default: () => React.ReactElement }) => void =
      () => {};
    const chunk = new Promise<{ default: () => React.ReactElement }>(
      (resolve) => {
        release = resolve;
      },
    );
    const Lazy = getLazyContribution({ id: "/fallback-host", load: () => chunk });
    const view = render(
      <ContributionFallbackContext.Provider value={<p>frame</p>}>
        <Lazy />
      </ContributionFallbackContext.Provider>,
    );
    expect(view.getByText("frame")).toBeDefined();
    await act(async () => {
      release({ default: () => <p>page</p> });
    });
    expect(await view.findByText("page")).toBeDefined();
    expect(view.queryByText("frame")).toBeNull();
  });

  it("shows nothing without one, and never hands it to a lazy contribution nested in the page", async () => {
    let releaseOuter: (module: { default: () => React.ReactElement }) => void =
      () => {};
    const outerChunk = new Promise<{ default: () => React.ReactElement }>(
      (resolve) => {
        releaseOuter = resolve;
      },
    );
    const Inner = getLazyContribution({
      id: "/nested-inner",
      load: () => new Promise(() => {}),
    });
    const Outer = getLazyContribution({
      id: "/nested-outer",
      load: () => outerChunk,
    });
    const view = render(
      <ContributionFallbackContext.Provider value={<p>frame</p>}>
        <Outer />
      </ContributionFallbackContext.Provider>,
    );
    await act(async () => {
      releaseOuter({ default: () => <Inner /> });
    });
    // The nested contribution is still loading, and must not show the host's frame.
    expect(view.queryByText("frame")).toBeNull();

    const bare = render(<Inner />);
    expect(bare.container.textContent).toBe("");
  });

  it("ExtensionComponent hands its `fallback` to a lazy extension while the chunk loads", async () => {
    let release: (module: { default: () => React.ReactElement }) => void =
      () => {};
    const chunk = new Promise<{ default: () => React.ReactElement }>(
      (resolve) => {
        release = resolve;
      },
    );
    const extension = createSlotExtension(HomeSectionSlot, {
      id: "fallback-host.section",
      metadata: { id: "section", title: "Test title", order: 0 },
      load: () => chunk,
    });
    const view = render(
      <ExtensionComponent
        extension={extension}
        context={{ collapsed: false, setCollapsed: () => {} }}
        fallback={<p>host frame</p>}
      />,
    );
    expect(view.getByText("host frame")).toBeDefined();
    await act(async () => {
      release({ default: () => <p>section page</p> });
    });
    expect(await view.findByText("section page")).toBeDefined();
    expect(view.queryByText("host frame")).toBeNull();
  });
});
