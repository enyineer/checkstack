import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { getLazyContribution } from "./LazyContribution";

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
