import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Link } from "react-router";
import { FactList } from "./FactList";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { DropdownMenuItem, MenuCloseContext, MenuList } from "./Menu";
import { QueryErrorState } from "./QueryErrorState";
import { Spinner } from "./Spinner";
import { Disclosure } from "./Disclosure";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./Table";
import { BackLink } from "./BackLink";
import { KpiValue } from "./status/KpiValue";

afterEach(cleanup);

describe("FactList options", () => {
  const facts = [
    { label: "Host", value: "db-1" },
    { label: "Port", value: "5432" },
  ];
  it("sizes text and sets mono values", () => {
    const { container } = render(<FactList facts={facts} size="sm" mono />);
    expect(container.querySelector("dl")?.className).toContain("text-xs");
    expect(container.querySelector("dd")?.className).toContain("font-mono");
  });
  it("stacks the label over the value in columns", () => {
    const { container } = render(<FactList facts={facts} layout="stacked" columns={3} />);
    expect(container.querySelector("dl")?.className).toContain("sm:grid-cols-3");
    expect(container.querySelector("dl > div")?.className).not.toContain("contents");
  });
  it("fixes the label column width", () => {
    const { container } = render(<FactList facts={facts} labelWidth="10rem" />);
    const list = container.querySelector("dl") as HTMLElement;
    expect(list.style.getPropertyValue("--fact-label")).toBe("10rem");
    expect(list.className).toContain("sm:grid-cols-[minmax(0,var(--fact-label))_minmax(0,1fr)]");
  });
  // BC-72: on a phone a wide label column left half the row for the value.
  it("puts a wide label above its value on a phone, and keeps a narrow one beside it", () => {
    const wide = render(<FactList facts={facts} labelWidth="12rem" divided />).container.querySelector("dl");
    expect(wide?.className).toMatch(/(^| )grid-cols-1( |$)/);
    const narrow = render(<FactList facts={facts} labelWidth="8rem" />).container.querySelector("dl");
    expect(narrow?.className).not.toMatch(/(^| )grid-cols-1( |$)/);
  });
  it("draws hairlines between rows when divided but not above the first", () => {
    const { container } = render(<FactList facts={facts} divided />);
    const rows = [...container.querySelectorAll("dl > div")];
    expect(rows[0]?.className).toContain("[&>dd]:border-t-0");
    expect(rows[1]?.className).not.toContain("[&>dd]:border-t-0");
  });
  it("accepts node labels with an explicit key", () => {
    const { container } = render(
      <FactList facts={[{ key: "a", label: <b>Bold</b>, value: "x" }, { key: "b", label: <b>Bold</b>, value: "y" }]} />,
    );
    expect(container.querySelectorAll("dt")).toHaveLength(2);
  });
});

describe("Badge options", () => {
  it("renders a span, small and mono", () => {
    const { container } = render(<Badge size="sm" mono>v1.2</Badge>);
    const el = container.firstElementChild as HTMLElement;
    expect(el.tagName).toBe("SPAN");
    expect(el.className).toContain("font-mono");
    expect(el.className.split(/\s+/)).toContain("text-xs");
    // Nothing is smaller than 12px.
    expect(el.className).not.toMatch(/text-\[1[01]px\]/);
  });
  it("truncates and uses the text as the tooltip", () => {
    const { container } = render(<Badge truncate>a-very-long-label</Badge>);
    const el = container.firstElementChild as HTMLElement;
    expect(el.title).toBe("a-very-long-label");
    expect(el.className).toContain("min-w-0");
  });
  it("is a span by default, valid inside a paragraph", () => {
    const { container } = render(<Badge>x</Badge>);
    expect((container.firstElementChild as HTMLElement).tagName).toBe("SPAN");
    expect((container.firstElementChild as HTMLElement).className).toContain("px-1.5");
  });
});

describe("Button inline size", () => {
  it("has no box and inherits the font size", () => {
    const { getByRole } = render(<Button variant="link" size="inline">Retry</Button>);
    const className = getByRole("button").className;
    expect(className).toContain("h-auto");
    expect(className).toContain("p-0");
    expect(className).toContain("text-[length:inherit]");
    expect(className).not.toContain("h-8");
    expect(className).not.toContain("text-sm");
  });
});

describe("DropdownMenuItem options", () => {
  it("is disabled with the reason as its tooltip and does not fire", () => {
    const onClick = mock(() => {});
    const { getByRole } = render(
      <DropdownMenuItem disabled disabledReason="No access" onClick={onClick}>Edit</DropdownMenuItem>,
    );
    const item = getByRole("menuitem") as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    expect(item.title).toBe("No access");
    fireEvent.click(item);
    expect(onClick).not.toHaveBeenCalled();
  });
  it("marks a destructive tone and a dense row", () => {
    const { getByRole } = render(<DropdownMenuItem tone="danger" dense>Delete</DropdownMenuItem>);
    const className = getByRole("menuitem").className;
    expect(className).toContain("text-status-down-text");
    expect(className).toContain("px-2");
  });
  it("is a checked radio item when `selected` is given and still closes the menu", () => {
    const onClose = mock(() => {});
    const { getByRole } = render(
      <MenuCloseContext.Provider value={{ onClose }}>
        <DropdownMenuItem selected>Last 24 hours</DropdownMenuItem>
      </MenuCloseContext.Provider>,
    );
    const item = getByRole("menuitemradio");
    expect(item.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(item);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("QueryErrorState compact", () => {
  it("is one alert line with an inline retry", () => {
    const onRetry = mock(() => {});
    const { getByRole, container } = render(
      <QueryErrorState compact resource="teams" error={new Error("boom")} onRetry={onRetry} />,
    );
    expect(getByRole("alert").textContent).toContain("Could not load the teams.");
    expect(getByRole("alert").textContent).not.toContain("boom");
    expect(container.querySelector("[data-alert]")).toBeNull();
    fireEvent.click(getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("Spinner options", () => {
  it("shows a visible label as a status row", () => {
    const { getByRole } = render(<Spinner label="Loading teams..." />);
    expect(getByRole("status").textContent).toBe("Loading teams...");
  });
  it("spins a custom icon", () => {
    const Icon = (props: { className?: string }) => <svg data-testid="icon" className={props.className} />;
    const { getByTestId } = render(<Spinner icon={Icon as never} />);
    expect(getByTestId("icon").getAttribute("class")).toContain("animate-spin");
  });
});

describe("Disclosure row variant", () => {
  it("is a full-width header with trailing content outside the toggle", () => {
    const { getByRole, getByText } = render(
      <Disclosure variant="row" label="Run 12" trailing={<span>3s</span>}>
        <p>Details</p>
      </Disclosure>,
    );
    const toggle = getByRole("button", { name: "Run 12" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.className).toContain("flex-1");
    expect(toggle.contains(getByText("3s"))).toBe(false);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(getByText("Details")).toBeTruthy();
  });
});

describe("Table density and bare", () => {
  const sample = (props: { density?: "compact"; bare?: boolean }) =>
    render(
      <Table {...props}>
        <TableHeader><TableRow><TableHead>Code</TableHead></TableRow></TableHeader>
        <TableBody><TableRow><TableCell>404</TableCell></TableRow></TableBody>
      </Table>,
    );
  it("compact tightens rows, headers and cells", () => {
    const { container } = sample({ density: "compact" });
    expect(container.querySelector("th")?.className).toContain("h-7");
    expect(container.querySelector("td")?.className).toContain("py-1");
    expect(container.querySelector("tbody tr")?.className).toContain("h-8");
  });
  it("default keeps the roomy look", () => {
    const { container } = sample({});
    expect(container.querySelector("th")?.className).toContain("h-9");
    expect(container.querySelector("td")?.className).toContain("py-2");
  });
  it("bare skips the scroller wrapper", () => {
    const wrapped = sample({}).container;
    cleanup();
    const bare = sample({ bare: true }).container;
    expect(bare.firstElementChild?.tagName).toBe("TABLE");
    expect(wrapped.firstElementChild?.tagName).not.toBe("TABLE");
  });
});

describe("BackLink asChild", () => {
  it("wraps a router link, adding the arrow and keeping the destination", () => {
    const { getByRole } = render(
      <MemoryRouter>
        <BackLink asChild>
          <Link to="/systems">Systems</Link>
        </BackLink>
      </MemoryRouter>,
    );
    const link = getByRole("link", { name: "Systems" });
    expect(link.getAttribute("href")).toBe("/systems");
    expect(link.querySelector("svg")).toBeTruthy();
    expect(link.className).toContain("text-muted-foreground");
  });
  it("renders a real button (type=button) with only an onClick", () => {
    const { getByRole } = render(<BackLink onClick={() => {}} />);
    expect(getByRole("button", { name: "Back" }).getAttribute("type")).toBe("button");
  });
});

describe("KpiValue lg", () => {
  it("renders the 30px step", () => {
    const { container } = render(<KpiValue value={42} size="lg" />);
    expect(container.firstElementChild?.className).toContain("text-3xl");
  });
});

describe("MenuList", () => {
  it("is a named menu whose items the arrow keys reach, past the disabled ones", () => {
    const { getByRole } = render(
      <MenuList ariaLabel="Actions for checkout">
        <DropdownMenuItem>Edit</DropdownMenuItem>
        <DropdownMenuItem disabled>Pause</DropdownMenuItem>
        <DropdownMenuItem>Delete</DropdownMenuItem>
      </MenuList>,
    );
    const menu = getByRole("menu", { name: "Actions for checkout" });
    const press = (key: string) => {
      fireEvent.keyDown(menu, { key });
      return document.activeElement?.textContent;
    };
    expect(press("ArrowDown")).toBe("Edit");
    expect(press("ArrowDown")).toBe("Delete");
    expect(press("ArrowDown")).toBe("Edit");
    expect(press("ArrowUp")).toBe("Delete");
    expect(press("Home")).toBe("Edit");
    expect(press("End")).toBe("Delete");
  });

  it("closes the popover after a choice", () => {
    const onClose = mock(() => {});
    const { getByText } = render(
      <MenuList ariaLabel="Actions" onClose={onClose}>
        <DropdownMenuItem>Edit</DropdownMenuItem>
      </MenuList>,
    );
    fireEvent.click(getByText("Edit"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
