import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach } from "bun:test";
import { LocaleTabs } from "./LocaleTabs";
import { VariableChips } from "./VariableChips";

afterEach(cleanup);

describe("LocaleTabs", () => {
  const locales = [
    { code: "en", label: "English" },
    { code: "de", label: "Deutsch", incomplete: true },
  ];

  it("marks the active tab and calls back with the clicked locale", () => {
    const picked: string[] = [];
    const { getByRole } = render(
      <LocaleTabs
        locales={locales}
        value="en"
        onValueChange={(c) => picked.push(c)}
      />,
    );
    expect(
      getByRole("tab", { name: "English" }).getAttribute("aria-selected"),
    ).toBe("true");
    fireEvent.click(getByRole("tab", { name: /Deutsch/ }));
    expect(picked).toEqual(["de"]);
  });

  it("moves with the arrow keys, wrapping around", () => {
    const picked: string[] = [];
    const { getByRole } = render(
      <LocaleTabs
        locales={locales}
        value="en"
        onValueChange={(c) => picked.push(c)}
      />,
    );
    fireEvent.keyDown(getByRole("tab", { name: "English" }), {
      key: "ArrowLeft",
    });
    expect(picked).toEqual(["de"]);
  });

  it("flags a locale whose text is incomplete", () => {
    const { getByLabelText } = render(
      <LocaleTabs locales={locales} value="en" onValueChange={() => {}} />,
    );
    expect(getByLabelText("text missing")).toBeTruthy();
  });
});

describe("VariableChips", () => {
  it("inserts the variable name of the pressed chip", () => {
    const inserted: string[] = [];
    const { getByRole } = render(
      <VariableChips
        variables={[{ name: "system.name" }, { name: "since" }]}
        onInsert={(n) => inserted.push(n)}
      />,
    );
    fireEvent.click(getByRole("button", { name: "{{system.name}}" }));
    expect(inserted).toEqual(["system.name"]);
  });

  it("shows the label of a variable and still inserts its name", () => {
    const inserted: string[] = [];
    const { getByRole, container } = render(
      <VariableChips
        variables={[{ name: "problem.title", label: "problem title" }]}
        onInsert={(n) => inserted.push(n)}
      />,
    );
    fireEvent.click(getByRole("button", { name: "problem title" }));
    expect(inserted).toEqual(["problem.title"]);
    expect(container.textContent).not.toContain("{{");
  });

  it("does nothing while disabled", () => {
    const inserted: string[] = [];
    const { getByRole } = render(
      <VariableChips
        variables={[{ name: "since" }]}
        onInsert={(n) => inserted.push(n)}
        disabled
      />,
    );
    fireEvent.click(getByRole("button", { name: "{{since}}" }));
    expect(inserted).toEqual([]);
  });
});
