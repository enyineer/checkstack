import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AccessDenied } from "./AccessDenied";

describe("AccessDenied", () => {
  afterEach(() => cleanup());

  it("offers a way back to Home inside a router", () => {
    const { getByRole, getByText } = render(
      <MemoryRouter>
        <AccessDenied hint="Ask an admin." />
      </MemoryRouter>,
    );
    expect(getByText("Access denied")).toBeTruthy();
    expect(getByText("Ask an admin.")).toBeTruthy();
    expect(getByRole("link", { name: /Back to Home/ }).getAttribute("href")).toBe("/");
  });

  it("renders without a router and without the Home link", () => {
    const { queryByRole, getByText } = render(<AccessDenied />);
    expect(getByText("Access denied")).toBeTruthy();
    expect(queryByRole("link")).toBeNull();
  });
});
