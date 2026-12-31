import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { PageHeader } from "./Page";

/**
 * The page header's responsive contract. happy-dom does no layout, so this
 * pins the classes that produce it: every page's header depends on them, and
 * dropping one brings back the squeezed one-word-per-line title (a wide
 * toolbar kept its width and crushed the title) or a toolbar that runs off a
 * phone screen.
 */
function renderHeader() {
  const { container } = render(
    <PageHeader
      title="A long dashboard title"
      subtitle="Dashboard for Payments API"
      actions={
        <div className="flex items-center gap-2" data-testid="page-actions">
          <button type="button">Add</button>
          <button type="button">Save</button>
        </div>
      }
    />,
  );
  const title = container.querySelector("h1");
  const titleBlock = title?.parentElement?.parentElement?.parentElement;
  const row = titleBlock?.parentElement;
  const actionsBox = container.querySelector(
    "[data-testid=page-actions]",
  )?.parentElement;
  if (!title || !titleBlock || !row || !actionsBox) {
    throw new Error("header structure not found");
  }
  return { title, titleBlock, row, actionsBox };
}

describe("PageHeader responsive layout", () => {
  it("left-aligns on phones and wraps the row from md instead of squeezing", () => {
    const { row } = renderHeader();
    expect(row.className).toContain("items-start");
    expect(row.className).toContain("md:flex-row");
    expect(row.className).toContain("md:flex-wrap");
  });

  it("keeps the title block at least 16rem wide and lets long titles break", () => {
    const { title, titleBlock } = renderHeader();
    expect(titleBlock.className).toContain("md:min-w-64");
    expect(titleBlock.className).toContain("md:flex-1");
    // A 60-character name without spaces breaks inside the phone's width.
    expect(title.className).toContain("[overflow-wrap:anywhere]");
    expect(titleBlock.className).toContain("w-full");
    expect(titleBlock.className).toContain("min-w-0");
  });

  it("caps the actions at the page width and wraps the page's own wrapper", () => {
    const { actionsBox } = renderHeader();
    for (const cls of ["flex-wrap", "[&>div]:flex-wrap"]) {
      expect(actionsBox.className).toContain(cls);
    }
    // The row of the actions and the "..." menu is what the page width caps.
    expect(actionsBox.parentElement?.className).toContain("max-w-full");
  });
});

describe("PageHeader menu", () => {
  it("keeps the ... menu out of the wrapping buttons, so it stays beside the main one", () => {
    const { getByText } = render(
      <PageHeader
        title="Checkout"
        actions={<button type="button">Publish</button>}
        moreActions={<button type="button">Menu</button>}
      />,
    );
    const buttons = getByText("Publish").parentElement;
    const row = buttons?.parentElement;
    expect(buttons?.className).toContain("flex-wrap");
    expect(buttons?.contains(getByText("Menu"))).toBe(false);
    expect(row?.contains(getByText("Menu"))).toBe(true);
    expect(row?.className).not.toContain("flex-wrap");
  });
});

describe("PageHeader with a menu and no buttons", () => {
  it("keeps the menu beside the title on a phone instead of a row of its own", () => {
    const Nothing = () => null;
    const { container } = render(
      <PageHeader
        title="Acme status"
        actions={<Nothing />}
        moreActions={<button type="button">Menu</button>}
      />,
    );
    const buttons = container.querySelector("[data-page-buttons]");
    expect(buttons?.childNodes).toHaveLength(0);
    expect(buttons?.parentElement?.parentElement?.className).toContain(
      "[&:has([data-page-buttons]:empty)]:flex-row",
    );
  });
});

describe("PageHeader leading slot", () => {
  it("shows the leading element before the title", () => {
    const { container, getByTestId } = render(
      <PageHeader
        title="Profile"
        leading={<span data-testid="avatar">N</span>}
      />,
    );
    expect(getByTestId("avatar").textContent).toBe("N");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("renders no icon and no gradient defs by default (Porcelain)", () => {
    const { container } = render(<PageHeader title="Health" />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("linearGradient")).toBeNull();
    expect(container.innerHTML).not.toMatch(/aurora|gradient/);
  });
});

describe("PageHeader heading", () => {
  it("renders the page title as the page's one h1", () => {
    // Regression (UX critic M12): no page had an h1, so screen-reader heading
    // navigation had no page title.
    const { container } = render(<PageHeader title="Systems" />);
    const headings = container.querySelectorAll("h1");
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe("Systems");
  });
});

describe("PageHeader top gap", () => {
  it("adds no space above the title", () => {
    const { container } = render(<PageHeader title="Systems" />);
    expect((container.firstElementChild as HTMLElement).className).not.toMatch(
      /(^|\s)(md:)?(p|pt|py|mt|my)-/,
    );
  });
});

describe("PageHeader status", () => {
  it("shows a status with its own word", () => {
    const { getByText } = render(<PageHeader title="Checkout" status="down" />);
    expect(getByText("Down")).toBeDefined();
  });

  it("shows the object's word for it, right after the name", () => {
    const { container, getByText } = render(
      <PageHeader title="Database upgrade" status={{ kind: "maintenance", label: "In progress" }} />,
    );
    const badge = getByText("In progress");
    const title = container.querySelector("h1");
    expect(title?.nextElementSibling?.contains(badge)).toBe(true);
  });
});
