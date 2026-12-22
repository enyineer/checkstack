import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { X } from "lucide-react";
import { IconButton } from "./IconButton";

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
});
