import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { CodeBlock, InlineCode } from "./CodeBlock";
import { CODE_SURFACE_CLASS } from "./codeSurface";
import { CopyableValue } from "./CopyableValue";
import { Kbd } from "./Kbd";
import { Panel } from "./Panel";
import { EmptyHint } from "./EmptyHint";
import { Subheading } from "./Subheading";
import { ToastProvider } from "./ToastProvider";

afterEach(cleanup);

describe("CodeBlock", () => {
  it("is a focusable named region that keeps the text verbatim", () => {
    const { getByRole } = render(<CodeBlock code={"a\n  b"} ariaLabel="Response body" />);
    const region = getByRole("region", { name: "Response body" });
    expect(region.tagName).toBe("PRE");
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.textContent).toBe("a\n  b");
    expect(region.className).toContain("whitespace-pre");
    expect(region.className).toContain("max-h-64");
  });
  it("wraps, grows, and adds a copy button on request", () => {
    const { getByRole } = render(
      <ToastProvider>
        <CodeBlock code="x" ariaLabel="Command" wrap maxHeight="none" copyNoun="Command" />
      </ToastProvider>,
    );
    const region = getByRole("region", { name: "Command" });
    expect(region.className).toContain("whitespace-pre-wrap");
    expect(region.className).not.toContain("max-h-");
    expect(getByRole("button", { name: "Copy Command" })).toBeTruthy();
  });
  it("wraps long lines on a phone and scrolls from sm up", () => {
    const { getByRole } = render(<CodeBlock code="x" ariaLabel="Command" />);
    const { className } = getByRole("region", { name: "Command" });
    expect(className).toMatch(/(^|\s)whitespace-pre-wrap(\s|$)/);
    expect(className).toContain("sm:whitespace-pre");
  });
  it("is the same box as CopyableValue, with the copy button inside", () => {
    const { getByRole, getByText } = render(
      <ToastProvider>
        <CodeBlock code="a" ariaLabel="Command" copyNoun="Command" />
        <CopyableValue value="b" noun="Token" />
      </ToastProvider>,
    );
    const box = getByText("b").parentElement;
    for (const token of CODE_SURFACE_CLASS.split(" ")) {
      expect(getByRole("region", { name: "Command" }).className).toContain(token);
      expect(box?.className).toContain(token);
    }
    expect(box?.contains(getByRole("button", { name: "Copy Token" }))).toBe(true);
  });
  it("renders inline code and keys", () => {
    const { container } = render(
      <p>
        <InlineCode>--force</InlineCode> <Kbd>Esc</Kbd>
      </p>,
    );
    expect(container.querySelector("code")?.textContent).toBe("--force");
    expect(container.querySelector("kbd")?.textContent).toBe("Esc");
  });
});

describe("Panel", () => {
  it("always has an opaque fill and a border", () => {
    const raised = render(<Panel>x</Panel>).container.firstElementChild as HTMLElement;
    expect(raised.className).toContain("bg-card");
    expect(raised.className).toContain("border-border");
    cleanup();
    const inset = render(<Panel surface="inset" padding="lg" as="section">x</Panel>).container
      .firstElementChild as HTMLElement;
    expect(inset.tagName).toBe("SECTION");
    expect(inset.className).toContain("bg-surface-inset");
    expect(inset.className).toContain("p-4");
  });
});

describe("EmptyHint", () => {
  it("is one muted line", () => {
    const { container } = render(<EmptyHint>No headers.</EmptyHint>);
    expect(container.querySelector("p")?.textContent).toBe("No headers.");
    expect(container.querySelector("p")?.className).toContain("text-muted-foreground");
  });
});

describe("Subheading", () => {
  it("renders the requested level without any outer margin", () => {
    const { container } = render(<Subheading headingLevel={4}>Request</Subheading>);
    const heading = container.querySelector("h4");
    expect(heading?.textContent).toBe("Request");
    expect(heading?.className).not.toMatch(/\bm[tb]?-\d/);
  });
  it("has a label tone, a count and an actions row", () => {
    const { container, getByText } = render(
      <Subheading variant="label" count={3} actions={<button type="button">Add</button>}>
        Recurring
      </Subheading>,
    );
    expect(container.querySelector("h3")?.className).toContain("text-xs");
    expect(container.querySelector("h3")?.textContent).toBe("Recurring3");
    expect(getByText("Add")).toBeTruthy();
  });
});
