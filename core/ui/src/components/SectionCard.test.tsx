import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import React from "react";
import { MemoryRouter } from "react-router";
import {
  SECTION_ROW_HEIGHT_CLASS,
  SectionCard,
  SectionCardAction,
  SectionCardIconButton,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
  SectionCardSkeleton,
  SectionCardSubheading,
} from "./SectionCard";

afterEach(() => cleanup());

const renderInRouter = (node: React.ReactElement) =>
  render(<MemoryRouter>{node}</MemoryRouter>);

describe("SectionCard", () => {
  it("is an opaque bordered frame labelled by its title", () => {
    const view = renderInRouter(
      <SectionCard title="Reliability">body</SectionCard>,
    );
    const frame = view.getByRole("region", { name: "Reliability" });
    expect(frame.getAttribute("data-section-frame")).toBe("card");
    expect(frame.className).toContain("bg-card");
    expect(frame.className).toContain("border");
    expect(view.getByRole("heading", { level: 2 }).textContent).toBe("Reliability");
  });

  it("renders the title at one size and weight, with every header part", () => {
    const view = renderInRouter(
      <SectionCard
        title="Platform problems"
        icon={<svg data-testid="icon" />}
        badge={<span data-testid="badge">3</span>}
        meta="last 7 days"
        action={<SectionCardAction to="/problems">View all</SectionCardAction>}
      >
        body
      </SectionCard>,
    );
    const heading = view.getByRole("heading", { name: "Platform problems" });
    expect(heading.className).toContain("text-sm");
    expect(heading.className).toContain("font-semibold");
    expect(view.getByTestId("icon")).toBeTruthy();
    expect(view.getByTestId("badge").textContent).toBe("3");
    expect(view.getByText("last 7 days").className).toContain("truncate");
    const action = view.getByRole("link", { name: "View all" });
    expect(action.getAttribute("href")).toBe("/problems");
    // The action sits right-aligned in its own slot.
    expect(action.parentElement?.className).toContain("ml-auto");
  });

  it("keeps the title for assistive technology only when hidden", () => {
    const view = renderInRouter(
      <SectionCard title="Health" hideTitle>
        verdict
      </SectionCard>,
    );
    expect(view.getByRole("heading", { name: "Health" }).className).toContain("sr-only");
    expect(view.container.querySelector("header")).toBeNull();
  });

  it("the group variant has the same header over an unboxed body", () => {
    const view = renderInRouter(
      <SectionCard title="Your dashboards" variant="group">
        body
      </SectionCard>,
    );
    const frame = view.getByRole("region", { name: "Your dashboards" });
    expect(frame.getAttribute("data-section-frame")).toBe("group");
    expect(frame.className).not.toContain("bg-card");
  });

  it("renders footer actions in the shared footer row", () => {
    const onClick = mock(() => {});
    const view = renderInRouter(
      <SectionCard
        title="Your dashboards"
        footer={<SectionCardAction onClick={onClick}>Add another dashboard</SectionCardAction>}
      >
        body
      </SectionCard>,
    );
    fireEvent.click(view.getByRole("button", { name: "Add another dashboard" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector("footer")?.textContent).toContain("Add another dashboard");
  });
});

describe("SectionCardRow", () => {
  it("is a link row with title, secondary text, trailing meta and a status", () => {
    const view = renderInRouter(
      <SectionCardList>
        <SectionCardRow
          to="/systems/1"
          status="down"
          title="Payments API"
          secondary="Port closed"
          trailing="2m"
        />
      </SectionCardList>,
    );
    const link = view.getByRole("link");
    expect(link.getAttribute("href")).toBe("/systems/1");
    expect(link.textContent).toContain("Payments API");
    expect(link.textContent).toContain("Port closed");
    expect(link.textContent).toContain("2m");
    expect(link.className).toContain(SECTION_ROW_HEIGHT_CLASS);
    // Long titles truncate instead of widening the row.
    expect(view.getByText("Payments API").parentElement?.className).toContain("truncate");
  });

  it("keeps controls outside the link, with accessible labels", () => {
    const onUp = mock(() => {});
    const view = renderInRouter(
      <SectionCardList>
        <SectionCardRow
          to="/d/1"
          title="Ops"
          actions={<SectionCardIconButton label="Move Ops up" icon={<svg />} onClick={onUp} />}
        />
      </SectionCardList>,
    );
    const button = view.getByRole("button", { name: "Move Ops up" });
    expect(view.getByRole("link").contains(button)).toBe(false);
    fireEvent.click(button);
    expect(onUp).toHaveBeenCalledTimes(1);
  });

  it("is a button row when given onClick, and plain otherwise", () => {
    const onClick = mock(() => {});
    const view = renderInRouter(
      <SectionCardList>
        <SectionCardRow title="Clickable" onClick={onClick} />
        <SectionCardRow title="Plain" />
      </SectionCardList>,
    );
    fireEvent.click(view.getByRole("button", { name: "Clickable" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(view.getAllByRole("button")).toHaveLength(1);
  });
});

describe("SectionCard parts", () => {
  it("an empty line is not an alert; an error line is, and never reads as empty", () => {
    const retry = mock(() => {});
    const view = renderInRouter(
      <>
        <SectionCardMessage action={<SectionCardAction to="/slos/new">Create SLO</SectionCardAction>}>
          No SLOs yet
        </SectionCardMessage>
        <SectionCardMessage
          tone="error"
          action={<SectionCardAction onClick={retry}>Retry</SectionCardAction>}
        >
          Couldn&apos;t load SLOs
        </SectionCardMessage>
      </>,
    );
    const alerts = view.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.textContent).toContain("Couldn't load SLOs");
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(view.getByRole("link", { name: "Create SLO" })).toBeTruthy();
  });

  it("renders a sub-heading with a count", () => {
    const view = renderInRouter(
      <SectionCardSubheading count={2}>Recurring</SectionCardSubheading>,
    );
    expect(view.getByRole("heading", { level: 3 }).textContent).toBe("Recurring2");
  });
});

describe("SectionCardSkeleton", () => {
  it("has the final frame's header and row height, so nothing moves on load", () => {
    const rows = 3;
    const skeleton = renderInRouter(
      <SectionCardSkeleton title="Reliability" rows={rows} icon={<svg />} />,
    );
    const skeletonFrame = skeleton.container.querySelector("[data-section-frame]");
    const skeletonHeader = skeleton.container.querySelector("header");
    const skeletonRows = [...skeleton.container.querySelectorAll("[data-section-skeleton-row]")];
    expect(skeletonFrame?.getAttribute("aria-busy")).toBe("true");
    expect(skeletonRows).toHaveLength(rows);
    cleanup();

    const real = renderInRouter(
      <SectionCard title="Reliability" icon={<svg />}>
        <SectionCardList>
          {Array.from({ length: rows }, (_, index) => (
            <SectionCardRow key={index} title={`Row ${index}`} />
          ))}
        </SectionCardList>
      </SectionCard>,
    );
    const realFrame = real.container.querySelector("[data-section-frame]");
    const realHeader = real.container.querySelector("header");
    const realRows = [...real.container.querySelectorAll("li > div")];

    // Same frame, same header classes, same per-row height class.
    expect(skeletonFrame?.className.replace("min-w-0", "")).toBe(
      realFrame?.className.replace("min-w-0", ""),
    );
    expect(skeletonHeader?.className).toBe(realHeader?.className);
    expect(skeletonHeader?.textContent).toBe(realHeader?.textContent);
    for (const row of skeletonRows) {
      expect(row.className).toContain(SECTION_ROW_HEIGHT_CLASS);
    }
    for (const row of realRows) {
      expect(row.className).toContain(SECTION_ROW_HEIGHT_CLASS);
    }
  });
});

describe("collapsible", () => {
  const Foldable = ({ revision = 1 }: { revision?: number }) => {
    const [collapsed, setCollapsed] = React.useState(true);
    return (
      <SectionCard
        title="Reliability"
        collapsible
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        summary="1 SLO at risk"
        meta="SLOs now"
        action={<SectionCardAction onClick={() => {}}>Create SLO</SectionCardAction>}
      >
        <p>body {revision}</p>
      </SectionCard>
    );
  };

  it("folds to its header: summary instead of meta, no body, no action", () => {
    const view = renderInRouter(<Foldable />);
    const toggle = view.getByRole("button", { name: "Reliability" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(view.getByText("1 SLO at risk")).toBeTruthy();
    expect(view.queryByText(/body/)).toBeNull();
    expect(view.queryByText("Create SLO")).toBeNull();
    expect(view.container.querySelector("[data-section-frame]")?.className).toContain("bg-card");
  });

  it("unfolds and folds back with the SAME button, which keeps focus", () => {
    const view = renderInRouter(<Foldable />);
    const toggle = view.getByRole("button", { name: "Reliability" });
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(view.getByText("body 1")).toBeTruthy();
    expect(view.getByText("SLOs now")).toBeTruthy();
    expect(toggle.getAttribute("aria-controls")).toBe(
      view.getByText("body 1").parentElement?.id ?? "",
    );
    expect(document.activeElement).toBe(toggle);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.isConnected).toBe(true);
  });

  it("is uncontrolled with defaultCollapsed and reports every toggle", () => {
    const onCollapsedChange = mock(() => {});
    const view = renderInRouter(
      <SectionCard title="A" collapsible defaultCollapsed onCollapsedChange={onCollapsedChange}>
        x
      </SectionCard>,
    );
    fireEvent.click(view.getByRole("button", { name: "A" }));
    expect(onCollapsedChange).toHaveBeenLastCalledWith(false);
    expect(view.getByText("x")).toBeTruthy();
  });

  it("renders no toggle when not collapsible", () => {
    const view = renderInRouter(<SectionCard title="A">x</SectionCard>);
    expect(view.queryByRole("button")).toBeNull();
  });
});

describe("SectionCard header order", () => {
  const order = (html: Element) => {
    const heading = html.querySelector("h2") as HTMLElement;
    const icon = html.querySelector('[data-testid="icon"]') as HTMLElement;
    const chevron = html.querySelector("svg.lucide-chevron-right");
    const nodes = [...(heading.closest("header") as HTMLElement).querySelectorAll("*")];
    return {
      icon: nodes.indexOf(icon),
      heading: nodes.indexOf(heading),
      chevron: chevron ? nodes.indexOf(chevron) : -1,
    };
  };

  it("a plain section reads icon, then title", () => {
    const view = renderInRouter(
      <SectionCard title="Reliability" icon={<svg data-testid="icon" />}>
        body
      </SectionCard>,
    );
    const { icon, heading } = order(view.container);
    expect(icon).toBeGreaterThanOrEqual(0);
    expect(icon).toBeLessThan(heading);
  });

  it("a foldable section reads chevron, then icon, then title (never icon, chevron, title)", () => {
    const view = renderInRouter(
      <SectionCard
        title="Reliability"
        icon={<svg data-testid="icon" />}
        collapsible
        collapsed={false}
        onCollapsedChange={() => {}}
      >
        body
      </SectionCard>,
    );
    const { chevron, icon } = order(view.container);
    expect(chevron).toBeGreaterThanOrEqual(0);
    expect(chevron).toBeLessThan(icon);
  });
});

