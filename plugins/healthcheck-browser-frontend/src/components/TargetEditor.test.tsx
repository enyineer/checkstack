import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { PerformanceProvider } from "@checkstack/ui";
import type { Target } from "@checkstack/healthcheck-browser-common";
import { TargetEditor } from "./TargetEditor";

afterEach(cleanup);

const screen = new Proxy({} as ReturnType<typeof within>, {
  get: (_target, property) => (within(document.body) as never)[property],
});

const Host: React.FC<{ initial: Target; onTarget: (target: Target) => void }> = ({ initial, onTarget }) => {
  const [target, setTarget] = React.useState(initial);
  return (
    <PerformanceProvider>
      <TargetEditor
        idPrefix="t"
        target={target}
        onChange={(next) => {
          setTarget(next);
          onTarget(next);
        }}
      />
    </PerformanceProvider>
  );
};

describe("TargetEditor", () => {
  it("describes the element in words and lists the fallback chain in order", () => {
    render(<Host initial={{ role: "button", name: "Sign in", fallbacks: [{ css: "#a" }, { xpath: "//b" }] }} onTarget={() => {}} />);
    expect(screen.getByTestId("target-summary").textContent).toBe("button 'Sign in'");
    const fallbacks = screen.getAllByTestId("fallback");
    expect(fallbacks).toHaveLength(2);
    expect(fallbacks[0]?.textContent).toContain("1. element matching '#a'");
    expect(fallbacks[1]?.textContent).toContain("2. element at '//b'");
  });

  // Regression (J-52): nested grids put "Accessible name" lower than "Find by" and "Role".
  it("lays all fields of one row in one form grid", () => {
    render(<Host initial={{ role: "button", name: "Sign in" }} onTarget={() => {}} />);
    const grid = screen.getByLabelText("Accessible name").closest("[data-form-grid]");
    expect(grid).not.toBeNull();
    expect(screen.getByRole("combobox", { name: "Find by" }).closest("[data-form-grid]")).toBe(grid);
    expect(screen.getByRole("combobox", { name: "Role" }).closest("[data-form-grid]")).toBe(grid);
    expect(grid!.querySelector("[data-form-grid], .grid.gap-2")).toBeNull();
  });

  it("reorders, promotes and removes fallbacks", () => {
    const seen: Target[] = [];
    render(<Host initial={{ label: "Email", fallbacks: [{ css: "#a" }, { css: "#b" }] }} onTarget={(t) => seen.push(t)} />);
    fireEvent.click(screen.getByRole("button", { name: "Move fallback 2 up" }));
    expect(seen.at(-1)?.fallbacks).toEqual([{ css: "#b" }, { css: "#a" }]);
    fireEvent.click(screen.getAllByRole("button", { name: "Make first" })[0]!);
    expect(seen.at(-1)).toMatchObject({ css: "#b", fallbacks: [{ label: "Email" }, { css: "#a" }] });
    fireEvent.click(screen.getByRole("button", { name: "Remove fallback 1" }));
    expect(seen.at(-1)?.fallbacks).toEqual([{ css: "#a" }]);
  });

  it("disables the first fallback's Move up and the last one's Move down", () => {
    render(<Host initial={{ label: "Email", fallbacks: [{ css: "#a" }, { css: "#b" }] }} onTarget={() => {}} />);
    expect((screen.getByRole("button", { name: "Move fallback 1 up" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Move fallback 2 down" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("adds a fallback", () => {
    const seen: Target[] = [];
    render(<Host initial={{ role: "button" }} onTarget={(t) => seen.push(t)} />);
    fireEvent.click(screen.getByRole("button", { name: /Fallbacks/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add a fallback" }));
    expect(seen.at(-1)?.fallbacks).toEqual([{ css: "" }]);
  });

  it("does not show Pick on page unless the step offers it", () => {
    render(<Host initial={{ role: "button" }} onTarget={() => {}} />);
    expect(screen.queryByRole("button", { name: /Pick on page/ })).toBeNull();
  });
});
