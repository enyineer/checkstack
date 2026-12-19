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

  it("lets a long title shrink instead of pushing the move, menu and delete buttons off a narrow card", () => {
    const { getByText } = render(
      <ActionCard id="a" title={"A very long step sentence ".repeat(8)} trailing={<span>Passed 812 ms</span>} onDelete={() => {}}>
        body
      </ActionCard>,
    );
    // A flex child only shrinks (and its text only truncates) with min-w-0.
    const header = getByText(/A very long step sentence/).closest("button")!;
    expect(header.className).toContain("min-w-0");
  });
});
