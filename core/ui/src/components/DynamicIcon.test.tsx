import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { DynamicIcon } from "./DynamicIcon";

afterEach(cleanup);

describe("DynamicIcon plugin icons", () => {
  it("renders a built-in brand name synchronously", () => {
    const { container } = render(<DynamicIcon name="Github" />);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("renders a plugin svg inline with scripts and handlers stripped", () => {
    const { container } = render(
      <DynamicIcon
        name={{
          svg: '<svg viewBox="0 0 24 24" onload="x()"><script>alert(1)</script><path d="M0 0h24v24H0z" fill="currentColor"/></svg>',
        }}
      />,
    );
    expect(container.querySelector("path")).not.toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.innerHTML).not.toContain("onload");
  });

  it("renders nothing drawable for an unsafe-only svg", () => {
    const { container } = render(
      <DynamicIcon name={{ svg: "<svg><script>1</script></svg>" }} />,
    );
    expect(container.querySelector("svg")).toBeNull();
  });

  it("renders a plugin url as a lazy, referrer-less image", () => {
    const { container } = render(
      <DynamicIcon name={{ url: "https://cdn.example.com/logo.png" }} />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe("https://cdn.example.com/logo.png");
    expect(img?.getAttribute("alt")).toBe("");
    expect(img?.getAttribute("loading")).toBe("lazy");
    expect(img?.getAttribute("referrerpolicy")).toBe("no-referrer");
  });
});
