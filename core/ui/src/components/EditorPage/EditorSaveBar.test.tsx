import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { EditorSaveBar } from "./EditorPage";

afterEach(() => cleanup());

const issues = [{ section: "s", anchor: "a", message: "Enter a bot token" }];

function bar({
  dirty = false,
  onSave = () => {},
  onJump = () => {},
  publish,
  summary,
  warning,
}: {
  dirty?: boolean;
  onSave?: () => void;
  onJump?: (anchor: string) => void;
  publish?: React.ReactNode;
  summary?: string[];
  warning?: string;
} = {}) {
  return (
    <EditorSaveBar
      mode="create"
      issues={issues}
      dirty={dirty}
      pending={false}
      onSave={onSave}
      onJump={onJump}
      publish={publish}
      {...(summary ? { summary } : {})}
      {...(warning ? { warning } : {})}
    />
  );
}

describe("EditorSaveBar problems", () => {
  it("lists none before the first save attempt, edited or not (DEF-18)", () => {
    const view = render(bar());
    expect(view.queryByText("Enter a bot token")).toBeNull();
    view.rerender(bar({ dirty: true }));
    expect(view.queryByText("Enter a bot token")).toBeNull();
  });

  it("lists them after a save attempt, by button or Ctrl+S, and leads to the first one", () => {
    const onJump = mock((_anchor: string) => {});
    const view = render(bar({ onJump }));
    fireEvent.click(view.getByRole("button", { name: "Create" }));
    expect(view.getByText("Enter a bot token")).toBeTruthy();
    expect(onJump).toHaveBeenCalledWith("a");
    view.unmount();
    const second = render(bar());
    fireEvent.keyDown(globalThis as unknown as Window, { key: "s", ctrlKey: true });
    expect(second.getByText("Enter a bot token")).toBeTruthy();
  });

  it("starts quietly again once the draft was saved or discarded", () => {
    const view = render(bar({ dirty: true }));
    fireEvent.click(view.getByRole("button", { name: "Create" }));
    expect(view.getByText("Enter a bot token")).toBeTruthy();
    view.rerender(bar({ dirty: false }));
    view.rerender(bar({ dirty: true }));
    expect(view.queryByText("Enter a bot token")).toBeNull();
  });
});

describe("EditorSaveBar on a phone", () => {
  it("shortens Discard to one word and keeps its full name", () => {
    const view = render(
      <EditorSaveBar
        mode="edit"
        issues={[]}
        dirty
        pending={false}
        onSave={() => {}}
        onDiscard={() => {}}
        onCancel={() => {}}
        onJump={() => {}}
      />,
    );
    const discard = view.getByRole("button", { name: "Discard changes" });
    expect(discard.querySelector(".max-sm\\:sr-only")?.textContent).toBe(" changes");
  });
});

// Regression (fin/10): the note next to the buttons ended in "..." on a phone.
describe("EditorSaveBar notes", () => {
  it("wraps the summary and the warning instead of cutting them", () => {
    const view = render(bar({ summary: ["Calls everybody on the first step"] }));
    expect(view.getByText("Calls everybody on the first step").className).not.toMatch(/line-clamp|truncate/);
    view.rerender(bar({ warning: "Nobody is on call at night" }));
    expect(view.getByText("Nobody is on call at night").className).not.toMatch(/line-clamp|truncate/);
  });

  it("opens a line that is too long for the bar in full", () => {
    const long = `${"Runs on every system ".repeat(8)}and ends here`;
    const view = render(bar({ summary: [long] }));
    expect(view.queryByText(long)).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Show summary" }));
    expect(view.getByText(long)).toBeTruthy();
  });
});

describe("EditorSaveBar slots", () => {
  it("draws the page's publish button last", () => {
    const view = render(bar({ publish: <button type="button">Publish</button> }));
    expect(view.getAllByRole("button").at(-1)?.textContent).toBe("Publish");
  });

  it("gives the summary its own row while the bar has no room next to the publish button", () => {
    const classOf = (publish?: React.ReactNode) =>
      render(bar({ summary: ["Saves your draft"], publish }))
        .getAllByText("Saves your draft").at(-1)?.parentElement?.className;
    expect(classOf(<button type="button">Publish</button>)).not.toContain("sm:basis-0");
    expect(classOf()).toContain("sm:basis-0");
  });
});
