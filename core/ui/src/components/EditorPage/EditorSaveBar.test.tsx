import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { EditorSaveBar } from "./EditorPage";
import { shouldRevealIssues } from "./editor-page.logic";

afterEach(() => cleanup());

const issues = [{ section: "s", anchor: "a", message: "Bot token is required" }];

function bar({ dirty = false, onSave = () => {} }: { dirty?: boolean; onSave?: () => void } = {}) {
  return (
    <EditorSaveBar mode="create" issues={issues} dirty={dirty} saving={false} onSave={onSave} onJump={() => {}} />
  );
}

describe("EditorSaveBar blockers", () => {
  it("does not list blockers on an untouched form", () => {
    const view = render(bar());
    expect(view.queryByText(/Fix before saving/)).toBeNull();
    expect(view.queryByText("Bot token is required")).toBeNull();
  });

  it("lists them once the form is edited", () => {
    const view = render(bar({ dirty: true }));
    expect(view.getByText("Bot token is required")).toBeTruthy();
  });

  it("lists them after a save attempt, by button or Ctrl+S", () => {
    const view = render(bar());
    fireEvent.click(view.getByRole("button", { name: "Create" }));
    expect(view.getByText("Bot token is required")).toBeTruthy();
    view.unmount();
    const second = render(bar());
    fireEvent.keyDown(globalThis as unknown as Window, { key: "s", ctrlKey: true });
    expect(second.getByText("Bot token is required")).toBeTruthy();
  });

  it("reveals only when dirty or attempted", () => {
    expect(shouldRevealIssues({ dirty: false, attempted: false })).toBe(false);
    expect(shouldRevealIssues({ dirty: true, attempted: false })).toBe(true);
    expect(shouldRevealIssues({ dirty: false, attempted: true })).toBe(true);
  });
});
