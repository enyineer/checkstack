import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { EditorSaveBar } from "../components/EditorPage";
import { SHELL_BOTTOM_OFFSET_VAR } from "./shell-scroll";
import { useShellBottomBar } from "./useShellBottomBar";

afterEach(() => cleanup());

const offset = () => document.documentElement.style.getPropertyValue(SHELL_BOTTOM_OFFSET_VAR);

function Bar({ position = "sticky", height = 140, bottom = 0 }: { position?: "sticky" | "static"; height?: number; bottom?: number }) {
  const ref = useShellBottomBar();
  return (
    <div
      ref={(element) => {
        if (element) Object.defineProperty(element, "offsetHeight", { value: height, configurable: true });
        return ref(element);
      }}
      style={{ position, bottom }}
    />
  );
}

describe("useShellBottomBar", () => {
  it("tells the page how much a pinned bar covers, until the bar is gone", () => {
    const view = render(<Bar bottom={10} />);
    expect(offset()).toBe("150px");
    view.unmount();
    expect(offset()).toBe("");
  });

  it("covers nothing when the bar is not pinned", () => {
    render(<Bar position="static" />);
    expect(offset()).toBe("");
  });

  it("leaves the page alone when the bar is inside a dialog", () => {
    render(
      <div role="dialog">
        <Bar />
      </div>,
    );
    expect(offset()).toBe("");
  });

  it("is used by the editor's save bar", () => {
    const view = render(
      <EditorSaveBar mode="edit" issues={[]} dirty={false} saving={false} onSave={() => {}} onJump={() => {}} />,
    );
    expect(view.container.querySelector("[data-shell-bottom-bar]")).not.toBeNull();
  });
});
