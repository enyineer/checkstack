import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { EditorBody, EditorSaveBar, EditorSection } from "./EditorPage";

afterEach(() => cleanup());

const sections = [
  { id: "a", title: "Basics", anchor: "ed-a" },
  { id: "b", title: "Schedule", anchor: "ed-b" },
  { id: "c", title: "Notes", anchor: "ed-c" },
];
const issues = [{ section: "a", anchor: "ed-a", message: "Enter a title" }];

function page({ dirty }: { dirty: boolean }) {
  return (
    <EditorBody index={{ sections, issues: { a: 1, b: 0, c: 0 }, onJump: () => {} }}>
      <EditorSection anchor="ed-a" title="Basics" issueCount={1}>
        <p>fields</p>
      </EditorSection>
      <EditorSaveBar
        mode="create"
        issues={issues}
        dirty={dirty}
        pending={false}
        onSave={() => {}}
        onJump={() => {}}
      />
    </EditorBody>
  );
}

describe("EditorPage issue badges", () => {
  it("never blames the user on an untouched form (section badge and index count)", () => {
    const view = render(page({ dirty: false }));
    expect(view.queryByText("1 to fix")).toBeNull();
    expect(view.container.querySelector("[data-nav-column] span")).toBeNull();
  });

  it("does not blame the user while they are still filling it in", () => {
    const view = render(page({ dirty: true }));
    expect(view.queryByText("1 to fix")).toBeNull();
  });

  it("shows them after a save attempt", () => {
    const view = render(page({ dirty: false }));
    fireEvent.click(view.getByRole("button", { name: "Create" }));
    expect(view.getByText("1 to fix")).toBeTruthy();
    expect(view.container.querySelector("[data-nav-column] span")?.textContent).toBe("1");
  });
});

describe("EditorSaveBar layout", () => {
  it("is exactly as wide as the cards above it (no negative margin)", () => {
    const view = render(page({ dirty: false }));
    const bar = view.getByRole("button", { name: "Create" }).closest(".sticky");
    expect(bar?.className).not.toMatch(/(^|\s)-mx-/);
  });
});
