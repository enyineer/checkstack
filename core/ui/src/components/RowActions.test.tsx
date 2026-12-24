import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Pause } from "lucide-react";
import { MemoryRouter } from "react-router";
import { ACTION_LOOK } from "./ActionIcon";
import { RowAction, RowActionCluster } from "./RowActions";

afterEach(cleanup);

const noop = () => {};

describe("RowAction", () => {
  it("takes icon, word and color from its kind", () => {
    const view = render(<RowAction kind="delete" name="Checkout API" onClick={noop} />);
    const button = view.getByRole("button", { name: "Delete Checkout API" });
    expect(button.title).toBe("Delete");
    expect(button.className).toContain("text-destructive");
    expect(button.querySelector("svg.lucide-trash")).not.toBeNull();
  });

  it("brings its own look for an action of its own", () => {
    const view = render(<RowAction label="Pause" icon={Pause} name="Checkout API" onClick={noop} />);
    const button = view.getByRole("button", { name: "Pause Checkout API" });
    expect(button.className).not.toContain("text-destructive");
    expect(button.querySelector("svg.lucide-pause")).not.toBeNull();
  });

  it("does not mix the two", () => {
    // @ts-expect-error a kind decides the icon
    const mixed = <RowAction kind="edit" icon={Pause} name="x" />;
    expect(mixed).toBeDefined();
  });

  it("has the red bin on every kind that takes something away", () => {
    for (const kind of ["delete", "remove", "revoke", "uninstall"] as const) {
      expect(ACTION_LOOK[kind].tone).toBe("danger");
      expect(ACTION_LOOK[kind].icon).toBe(ACTION_LOOK.delete.icon);
    }
  });
});

describe("RowActionCluster", () => {
  it("is as wide as its buttons in a table and may wrap on a card", () => {
    // Regression: "Acknowledge" and "Resolve" stood on two lines beside room.
    const cluster = (labeled: boolean) =>
      render(<RowActionCluster set={{ controls: <button type="button">Go</button> }} name="Row" labeled={labeled} />)
        .container.firstElementChild?.className;
    expect(cluster(false)).toContain("w-max");
    expect(cluster(true)).toContain("flex-wrap");
    expect(cluster(true)).not.toContain("w-max");
  });

  it("shows the first action and puts the rest into the menu, off with a reason", async () => {
    const view = render(
      <MemoryRouter>
        <RowActionCluster
          name="Checkout API"
          set={{
            primary: { kind: "edit", to: "/edit" },
            more: [{ kind: "delete", disabledReason: "Managed in Git", onClick: noop }],
          }}
        />
      </MemoryRouter>,
    );
    expect(view.getByRole("link", { name: "Edit Checkout API" })).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: /More actions/ }));
    const item = await view.findByRole("menuitem", { name: /Delete/ });
    expect(item.textContent).toContain("Managed in Git");
  });
});
