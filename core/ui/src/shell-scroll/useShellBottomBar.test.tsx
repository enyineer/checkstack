import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { defineForm } from "@checkstack/common";
import { z } from "zod";
import { SchemaForm } from "../components/DynamicForm";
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

  it("keeps room for the tallest of several bars, and for the one that stays", () => {
    const view = render(<><Bar key="a" height={60} /><Bar key="b" height={90} /></>);
    expect(offset()).toBe("90px");
    view.rerender(<><Bar key="a" height={60} /></>);
    expect(offset()).toBe("60px");
  });

  it("is used by a form with a sticky save bar, and not by a static one", () => {
    const form = defineForm(z.object({ name: z.string() }));
    const formWith = (saveBar: "sticky" | "static") => (
      <SchemaForm form={form} value={{ name: "a" }} onValueChange={() => {}} onSubmit={() => {}} saveBar={saveBar} />
    );
    const bars = (view: ReturnType<typeof render>) => view.container.querySelectorAll("[data-shell-bottom-bar]").length;
    expect(bars(render(formWith("sticky")))).toBe(1);
    expect(bars(render(formWith("static")))).toBe(0);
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
      <EditorSaveBar mode="edit" issues={[]} dirty={false} pending={false} onSave={() => {}} onJump={() => {}} />,
    );
    expect(view.container.querySelector("[data-shell-bottom-bar]")).not.toBeNull();
  });
});
