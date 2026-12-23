import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { useEditorSections } from "./EditorPage";

const env = import.meta.env as Record<string, string | undefined>;

afterEach(() => {
  cleanup();
  delete env.DEV;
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
    expect(sectionProps("when").title).toBe("when");
  });
});
