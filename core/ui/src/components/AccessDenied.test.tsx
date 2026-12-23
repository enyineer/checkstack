import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AccessDenied } from "./AccessDenied";

afterEach(() => cleanup());

describe("AccessDenied", () => {
  it("names the page, gives one reason and one person to ask, and a way on", () => {
    const { container, getByRole, getByText } = render(
      <MemoryRouter>
        <AccessDenied
          pageTitle="Secrets"
          reason="You need the right to manage secrets to open this page."
          ask="Ask an administrator."
        />
      </MemoryRouter>,
    );
    expect(container.querySelector("h1")?.textContent).toBe("Secrets");
    expect(getByText("Access denied")).toBeTruthy();
    expect(
      getByText(
        "You need the right to manage secrets to open this page. Ask an administrator.",
      ),
    ).toBeTruthy();
    expect(getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
  });

  it("leaves the h1 to the page header when it sits below one", () => {
    const { container } = render(<AccessDenied />);
    expect(container.querySelector("h1")).toBeNull();
  });

  it("offers Go back only when the app has a page to go back to", () => {
    const denied = (
      <MemoryRouter>
        <AccessDenied />
      </MemoryRouter>
    );
    const first = render(denied);
    expect(first.queryByRole("button", { name: "Go back" })).toBeNull();
    cleanup();
    globalThis.history.replaceState({ idx: 2 }, "");
    try {
      expect(render(denied).getByRole("button", { name: "Go back" })).toBeTruthy();
    } finally {
      globalThis.history.replaceState(null, "");
    }
  });

  it("renders without a router, without buttons", () => {
    const { queryByRole, getByText } = render(<AccessDenied />);
    expect(getByText("Access denied")).toBeTruthy();
    expect(queryByRole("link")).toBeNull();
  });
});
