import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { SaveChangesButton } from "./SaveChangesButton";

afterEach(cleanup);

describe("SaveChangesButton", () => {
  it("is off and says why until something changed", () => {
    const onSave = mock(() => {});
    const view = render(<SaveChangesButton dirty={false} onSave={onSave} />);
    const idle = view.getByRole("button", { name: "No changes" }) as HTMLButtonElement;
    expect(idle.disabled).toBe(true);

    view.rerender(<SaveChangesButton dirty onSave={onSave} />);
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    expect(onSave).toHaveBeenCalledTimes(1);

    view.rerender(<SaveChangesButton dirty pending onSave={onSave} />);
    expect((view.getByRole("button", { name: "Saving..." }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("submits the form it is in when it has no handler", () => {
    const view = render(<SaveChangesButton dirty />);
    expect(view.getByRole("button").getAttribute("type")).toBe("submit");
  });
});
