import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { Activity } from "lucide-react";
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
      icon={Activity}
      actions={
        <div className="flex items-center gap-2" data-testid="page-actions">
          <button type="button">Add</button>
          <button type="button">Save</button>
        </div>
      }
    />,
  );
  const title = container.querySelector("h2");
  const titleBlock = title?.parentElement?.parentElement;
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
    expect(title.className).toContain("break-words");
  });

  it("caps the actions at the page width and wraps the page's own wrapper", () => {
    const { actionsBox } = renderHeader();
    for (const cls of ["max-w-full", "flex-wrap", "[&>div]:flex-wrap"]) {
      expect(actionsBox.className).toContain(cls);
    }
  });
});

describe("PageHeader leading slot", () => {
  it("shows the leading element before the title", () => {
    const { container, getByTestId } = render(
      <PageHeader
        title="Profile"
        icon={Activity}
        leading={<span data-testid="avatar">N</span>}
      />,
    );
    expect(getByTestId("avatar").textContent).toBe("N");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("renders no icon and no gradient defs by default (Porcelain)", () => {
    const { container } = render(<PageHeader title="Health" icon={Activity} />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("linearGradient")).toBeNull();
    expect(container.innerHTML).not.toMatch(/aurora|gradient/);
  });
});
