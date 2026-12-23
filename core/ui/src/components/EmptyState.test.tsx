import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { EmptyState } from "./EmptyState";
import { ListEmptyState } from "./ListEmptyState";

afterEach(() => cleanup());

describe("EmptyState pattern", () => {
  it("always shows an icon, the title, what it is and why it is empty", () => {
    const view = render(
      <EmptyState
        title="No teams yet"
        description="Teams own systems and decide who can change them."
        reason="Nothing is set up yet."
        actions={<button type="button">New team</button>}
      />,
    );
    expect(view.container.querySelector("svg")).not.toBeNull();
    expect(view.getByText("No teams yet")).toBeTruthy();
    expect(view.getByText(/Teams own systems/)).toBeTruthy();
    expect(view.getByText("Nothing is set up yet.")).toBeTruthy();
    expect(view.getByRole("button", { name: "New team" })).toBeTruthy();
  });

  it("opts out of the icon with icon={null}", () => {
    const view = render(<EmptyState title="No data" icon={null} />);
    expect(view.container.querySelector("svg")).toBeNull();
  });

  it("drops its own card chrome when embedded in a card", () => {
    const flush = render(<EmptyState title="A" />);
    expect(flush.container.firstElementChild?.className).toContain("border-dashed");
    cleanup();
    const embedded = render(<EmptyState title="B" embedded />);
    const className = embedded.container.firstElementChild?.className ?? "";
    expect(className).toContain("border-0");
    expect(className).not.toContain("border-dashed");
  });

  it("ListEmptyState forwards the reason and keeps the default icon", () => {
    const view = render(
      <ListEmptyState resource="teams" description="What teams are." reason="Why." />,
    );
    expect(view.getByText("No teams yet")).toBeTruthy();
    expect(view.getByText("Why.")).toBeTruthy();
    expect(view.container.querySelector("svg")).not.toBeNull();
  });
});

describe("EmptyState icon", () => {
  it("is drawn in the readable muted ink, not a faded one", () => {
    const { container } = render(<EmptyState title="No teams yet" />);
    const holder = container.querySelector("svg")?.parentElement;
    expect(holder?.className.split(/\s+/)).toContain("text-muted-foreground");
  });
});
