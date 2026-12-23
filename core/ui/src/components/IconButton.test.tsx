import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { X } from "lucide-react";
import { DeleteIconButton, IconButton } from "./IconButton";

afterEach(cleanup);

describe("IconButton", () => {
  it("is named by its label, which is also its tooltip", () => {
    const { getByRole } = render(<IconButton label="Dismiss" icon={<X />} />);
    const button = getByRole("button", { name: "Dismiss" });
    expect(button.getAttribute("title")).toBe("Dismiss");
    expect(button.getAttribute("type")).toBe("button");
  });

  it("maps size to the 32/24/20px boxes", () => {
    const sizes = (["md", "sm", "xs"] as const).map((size) => {
      const { getByRole, unmount } = render(<IconButton label={size} icon={<X />} size={size} />);
      const className = getByRole("button").className;
      unmount();
      return className;
    });
    expect(sizes[0]).toContain("size-8");
    expect(sizes[1]).toContain("size-6");
    expect(sizes[1]).not.toContain("size-8");
    expect(sizes[2]).toContain("size-5");
  });

  it("clicks and respects disabled", () => {
    const onClick = mock(() => {});
    const { getByRole, rerender } = render(<IconButton label="Go" icon={<X />} onClick={onClick} />);
    fireEvent.click(getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<IconButton label="Go" icon={<X />} onClick={onClick} disabled />);
    expect((getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps the variant's own color: a destructive icon is red, not muted", () => {
    const { getByRole, rerender } = render(<IconButton label="Delete" icon={<X />} variant="destructive" />);
    expect(getByRole("button").className).toContain("text-status-down-text");
    expect(getByRole("button").className).not.toContain("text-muted-foreground");
    rerender(<IconButton label="Close" icon={<X />} />);
    expect(getByRole("button").className).toContain("text-muted-foreground");
  });
});

describe("DeleteIconButton", () => {
  it("is a named, red bin in every size", () => {
    const onClick = mock(() => {});
    const { getByRole } = render(<DeleteIconButton label="Delete Checkout API" size="sm" onClick={onClick} />);
    const button = getByRole("button", { name: "Delete Checkout API" });
    expect(button.querySelector("svg.lucide-trash")).not.toBeNull();
    expect(button.className.split(/\s+/)).toContain("text-status-down-text");
    expect(button.className).not.toContain("text-muted-foreground");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
