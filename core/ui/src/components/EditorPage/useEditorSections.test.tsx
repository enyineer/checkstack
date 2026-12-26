import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useEditorSections } from "./EditorPage";

const env = import.meta.env as Record<string, string | undefined>;

afterEach(() => {
  cleanup();
  env.DEV = "";
});

const sectionProps = (id: string) =>
  renderHook(() => useEditorSections<string>({ prefix: "t", sections: [{ id: "what", title: "What" }] })).result.current
    .sectionProps(id);

describe("useEditorSections titles", () => {
  it("fails in development when a section has no title", () => {
    env.DEV = "true";
    expect(sectionProps("what").title).toBe("What");
    expect(() => sectionProps("when")).toThrow('the section "when" has no title');
  });

  it("keeps the page up in production", () => {
    // Emptied, not deleted: newer Bun versions report DEV as true in tests.
    env.DEV = "";
    expect(sectionProps("when").title).toBe("when");
  });
});

describe("useEditorSections open sections", () => {
  const setup = (initialExpanded?: string[]) =>
    renderHook(
      ({ ids }: { ids: string[] }) =>
        useEditorSections<string>({
          prefix: "t",
          sections: ids.map((id) => ({ id, title: id })),
          ...(initialExpanded ? { initialExpanded } : {}),
        }),
      { initialProps: { ids: ["type"] } },
    );

  it("opens a section that appears later, such as the settings of the chosen type", () => {
    const { result, rerender } = setup();
    rerender({ ids: ["type", "connection"] });
    expect(result.current.isExpanded("connection")).toBe(true);
    act(() => result.current.setExpanded("connection", false));
    expect(result.current.isExpanded("connection")).toBe(false);
  });

  it("keeps it closed on a page that names the open ones", () => {
    const { result, rerender } = setup(["type"]);
    rerender({ ids: ["type", "connection"] });
    expect(result.current.isExpanded("type")).toBe(true);
    expect(result.current.isExpanded("connection")).toBe(false);
  });
});

describe("useEditorSections jumps", () => {
  const frames = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));
  const addInput = (id: string) => {
    const input = document.createElement("input");
    input.id = id;
    input.scrollIntoView = () => {};
    document.body.append(input);
    return input;
  };
  const setup = () =>
    renderHook(
      ({ title }: { title: string }) =>
        useEditorSections<string>({ prefix: "t", sections: [{ id: "what", title }] }),
      { initialProps: { title: "What" } },
    );

  afterEach(() => document.body.replaceChildren());

  it("lands on a field that appears after the jump was asked for", async () => {
    const { result } = setup();
    act(() => result.current.jumpTo("late-field"));
    await frames();
    const input = addInput("late-field");
    await frames();
    expect(document.activeElement).toBe(input);
  });

  it("does not take the cursor back when the sections change later", async () => {
    const { result, rerender } = setup();
    const first = addInput("first");
    const second = addInput("second");
    act(() => result.current.jumpTo("first"));
    await frames();
    expect(document.activeElement).toBe(first);
    second.focus();
    rerender({ title: "Something else" });
    await frames();
    expect(document.activeElement).toBe(second);
  });
});
