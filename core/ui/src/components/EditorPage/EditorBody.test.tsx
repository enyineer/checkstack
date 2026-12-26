import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { EditorBody } from "./EditorPage";

afterEach(() => cleanup());

const index = (count: number) => ({
  sections: Array.from({ length: count }, (_, position) => ({
    id: `s${position}`,
    title: `Section ${position}`,
    anchor: `ed-s${position}`,
  })),
  issues: {},
  onJump: () => {},
});

describe("EditorBody section index", () => {
  it("hides the index for an editor with fewer than three sections", () => {
    for (const count of [0, 1, 2]) {
      const { container, unmount } = render(
        <EditorBody index={index(count)}>
          <p>form</p>
        </EditorBody>,
      );
      expect(container.querySelector("[data-nav-column]")).toBeNull();
      expect(container.textContent).toContain("form");
      unmount();
    }
  });

  it("shows the index, tagged as a navigation column, from three sections", () => {
    const { container } = render(
      <EditorBody index={index(3)}>
        <p>form</p>
      </EditorBody>,
    );
    const nav = container.querySelector("[data-nav-column]");
    expect(nav?.getAttribute("data-nav-column")).toBe("editor-section-index");
    expect(nav?.querySelectorAll("li")).toHaveLength(3);
  });
});
