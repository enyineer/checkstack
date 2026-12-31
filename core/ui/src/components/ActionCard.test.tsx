import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ActionCard } from "./ActionCard";

afterEach(cleanup);

describe("ActionCard step-editor features", () => {
  it("reports aria-expanded for an inline-expanding card", () => {
    const { getByText } = render(
      <ActionCard id="a" title="Card" defaultExpanded={false}>
        body
      </ActionCard>,
    );
    const header = getByText("Card").closest("button")!;
    expect(header.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(header);
    expect(header.getAttribute("aria-expanded")).toBe("true");
  });

  it("reports aria-expanded from `selected` when it opens a side panel", () => {
    const { getByText, rerender } = render(
      <ActionCard id="a" title="Card" onOpenSheet={() => {}} selected={false} />,
    );
    expect(getByText("Card").closest("button")!.getAttribute("aria-expanded")).toBe("false");
    rerender(<ActionCard id="a" title="Card" onOpenSheet={() => {}} selected />);
    expect(getByText("Card").closest("button")!.getAttribute("aria-expanded")).toBe("true");
  });

  it("renders Move up / Move down, disabled at the edges, and calls the handlers", () => {
    const up = mock(() => {});
    const { getByLabelText, rerender } = render(
      <ActionCard id="a" title="Card" reorder={{ onMoveUp: up }} />,
    );
    expect((getByLabelText("Move Card down") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(getByLabelText("Move Card up"));
    expect(up).toHaveBeenCalledTimes(1);
    rerender(<ActionCard id="a" title="Card" reorder={{ onMoveDown: () => {}, label: "Login" }} />);
    expect((getByLabelText("Move Login up") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows a trailing badge slot and no reorder buttons without `reorder`", () => {
    const { getByText, queryByLabelText } = render(
      <ActionCard id="a" title="Card" trailing={<span>badge</span>} />,
    );
    expect(getByText("badge")).toBeTruthy();
    expect(queryByLabelText("Move Card up")).toBeNull();
  });

  it("lets the title block shrink, so a long summary cannot push the header buttons out of the card", () => {
    // Regression: without `min-w-0` the header button grew to its text, and on
    // a phone the Move and menu buttons of a step card were cut off.
    const { getByText } = render(
      <ActionCard
        id="a"
        title="Card"
        summary={"GET /a/very/long/path/that/would/not/fit/on/a/phone/".repeat(4)}
        onOpenSheet={() => {}}
      />,
    );
    expect(getByText("Card").closest("button")!.className).toContain("min-w-0");
  });

  it("shows the kind only when it says more than the title", () => {
    const { getAllByText, rerender, getByText } = render(
      <ActionCard id="a" title="Delay" category="Delay" />,
    );
    expect(getAllByText("Delay")).toHaveLength(1);
    rerender(<ActionCard id="a" title="Create incident" category="Action" />);
    expect(getByText("Action")).toBeTruthy();
  });

  it("on a phone gives the name the row: arrows and Delete are in the menu, the status is under the name", () => {
    // Regression (LATE-53): four icon buttons cut "Click Buy now" to "Click b...".
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof globalThis.matchMedia;
    try {
      const down = mock(() => {});
      const remove = mock(() => {});
      const { getByRole, getByText, queryByLabelText } = render(
        <ActionCard
          id="a"
          title="Card"
          reorder={{ onMoveDown: down }}
          onDelete={remove}
          trailing={<span>Failed</span>}
          actions={[{ label: "Duplicate", onClick: () => {} }]}
        />,
      );
      expect(queryByLabelText("Move Card down")).toBeNull();
      expect(queryByLabelText("Delete action")).toBeNull();
      expect(getByText("Failed").parentElement!.className).toContain("basis-full");
      fireEvent.click(getByRole("button", { name: "More actions" }));
      const names = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
      expect(names).toEqual(["Move down", "Duplicate", "Delete"]);
      fireEvent.click(getByText("Move down"));
      expect(down).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.matchMedia = original;
    }
  });
});
